#!/usr/bin/env python3
"""Validate the provisional T-401 labelled manifests against private evidence."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import sys
from urllib.parse import parse_qsl, urlsplit
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
ROOTS = {
    'sample_summary': ROOT / '.local/sampling/runs',
    'replay_feed_summary': ROOT / '.local/t501-captures',
    'publisher_full_story': ROOT / '.local/editorial',
}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def json_digest(value):
    return digest(json.dumps(value, sort_keys=True, ensure_ascii=False,
                             separators=(',', ':')).encode('utf-8'))


def evidence(path, kind):
    if not isinstance(path, str) or Path(path).is_absolute():
        raise ValueError('invalid evidence path')
    resolved = (ROOT / path).resolve()
    if not resolved.is_relative_to(ROOTS[kind].resolve()):
        raise ValueError('evidence path outside permitted root')
    return resolved.read_bytes()


def index(value):
    if type(value) is not int or value < 0:
        raise ValueError('invalid evidence index')
    return value


def normalized(url):
    parsed = urlsplit(url)
    if parsed.scheme not in ('http', 'https') or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError('invalid source URL')
    return (parsed.hostname.lower().removeprefix('www.'), parsed.path.rstrip('/') or '/',
            tuple(sorted((k, v) for k, v in parse_qsl(parsed.query) if not k.startswith('utm_'))))


def case_membership(row):
    return (row['group_sha256'], row['type'], row['split'], row['hard_negative'], row['label'])


def validate(paths, reviewed=None):
    counts = Counter()
    seen = {}
    ignored = 0
    cases = {}
    for path in paths:
        manifest = json.loads(path.read_text(encoding='utf-8'))
        if not isinstance(manifest.get('rows'), list):
            raise ValueError(f'{path}: missing rows array')
        for number, row in enumerate(manifest['rows'], 1):
            location = f'{path.name} row {number}'
            try:
                kind = row['type']
                if kind == 'desk_snapshot':
                    ignored += 1
                    continue
                if kind not in ROOTS:
                    raise ValueError('unknown row type')
                if row['label'] not in ('retrieve_full', 'exclude'):
                    raise ValueError('invalid label')
                if not isinstance(row['reason'], str) or not row['reason'].strip():
                    raise ValueError('missing reason')
                if type(row['hard_negative']) is not bool or (row['hard_negative'] and row['label'] != 'exclude'):
                    raise ValueError('invalid hard negative')
                if row['label_origin'] != 'provisional_researcher':
                    raise ValueError('invalid label origin')
                if row['scope'] != ('full_publisher_story' if kind == 'publisher_full_story' else 'summary_only'):
                    raise ValueError('invalid scope')
                pointer = row['pointer']
                if kind == 'sample_summary':
                    run = json.loads(evidence(pointer['run'], kind))
                    result = run['results'][index(pointer['result_index'])]
                    if result.get('role', 'candidate') != 'candidate' or result['source'] != row['source']:
                        raise ValueError('source or candidate role mismatch')
                    item = result['items'][index(pointer['item_index'])]
                    if json_digest(item) != row['item_sha256']:
                        raise ValueError('item hash mismatch')
                    url = item['link']
                else:
                    body = evidence(pointer['body'], kind)
                    if digest(body) != row['body_sha256']:
                        raise ValueError('response body hash mismatch')
                    if kind == 'replay_feed_summary':
                        item = ET.fromstring(body).findall('./channel/item')[index(pointer['item_index'])]
                        if digest(ET.tostring(item, encoding='utf-8')) != row['item_sha256']:
                            raise ValueError('XML item hash mismatch')
                        url = item.findtext('link')
                    else:
                        url = row['source_url']
                        if urlsplit(url).hostname != row['source_domain']:
                            raise ValueError('source domain mismatch')
                key = normalized(url)
                if key in seen:
                    raise ValueError(f'normalized URL duplicate of {seen[key]}')
                seen[key] = location
                group = digest(url.encode('utf-8'))
                if row['group_sha256'] != group:
                    raise ValueError('group hash mismatch')
                split = 'held_out' if int(group[:8], 16) % 5 == 0 else 'development'
                if row['split'] != split:
                    raise ValueError('split mismatch')
                cases[(path.name, number)] = case_membership(row)
                counts[(kind, split, row['hard_negative'])] += 1
            except (KeyError, TypeError, IndexError, ValueError, OSError, ET.ParseError) as exc:
                raise ValueError(f'{location}: {type(exc).__name__}: {exc}') from exc
    for kind in sorted(ROOTS):
        for split in ('development', 'held_out'):
            total = sum(counts[kind, split, negative] for negative in (False, True))
            print(f'{kind} {split}: {total} cases, {counts[kind, split, True]} hard negatives')
    print(f'Total: {sum(counts.values())} cases, {sum(v for (_, _, n), v in counts.items() if n)} hard negatives')
    print(f'Desk snapshots skipped (unlabelled; ratings not accessed): {ignored}')
    if reviewed is not None:
        validate_reviewed(reviewed, cases)


def reviewed_membership(overlay, cases):
    if overlay.get('schema') != 't401-reviewed-selection-v1' or overlay.get('status') != 'proposal_pending_sol_signoff':
        raise ValueError('invalid reviewed selection schema or status')
    if not isinstance(overlay.get('deferred'), list) or not isinstance(overlay.get('incidents'), list):
        raise ValueError('invalid reviewed selection arrays')
    used = set()
    def resolve(ref):
        if not isinstance(ref, dict) or set(ref) != {'manifest', 'row', 'group_sha256'}:
            raise ValueError('invalid overlay row')
        if not isinstance(ref['manifest'], str) or type(ref['row']) is not int:
            raise ValueError('invalid overlay row reference')
        key = (ref['manifest'], ref['row'])
        if key not in cases or cases[key][0] != ref['group_sha256']:
            raise ValueError('unknown overlay row or digest mismatch')
        if key in used:
            raise ValueError('repeated or conflicting overlay row')
        used.add(key)
        return key
    deferred = set()
    for ref in overlay['deferred']:
        key = resolve(ref)
        if not cases[key][3]:
            raise ValueError('deferred row is not a proposed hard negative')
        deferred.add(key)
    incidents = []
    ids = set()
    for incident in overlay['incidents']:
        if not isinstance(incident, dict) or set(incident) != {'id', 'members'} or not isinstance(incident['id'], str) or not incident['id'] or incident['id'] in ids:
            raise ValueError('invalid or repeated incident id')
        ids.add(incident['id'])
        if not isinstance(incident['members'], list) or len(incident['members']) < 2:
            raise ValueError('incident needs at least two members')
        members = [resolve(ref) for ref in incident['members']]
        split = 'development' if any(cases[key][2] == 'development' for key in members) else 'held_out'
        incidents.append((incident['id'], members, split))
    selected = {key: (case[2], case[0]) for key, case in cases.items() if key not in deferred}
    for incident, members, split in incidents:
        for key in members:
            selected[key] = (split, f'incident:{incident}')
    return selected


def validate_reviewed(path, cases):
    overlay = json.loads(path.read_text(encoding='utf-8'))
    selected = reviewed_membership(overlay, cases)
    splits = [split for split, _ in selected.values()]
    groups = len({group for _, group in selected.values()})
    negatives = sum(cases[key][3] for key in selected)
    print(f'Reviewed proposal: {len(selected)} admissible cases, {negatives} hard negatives, {groups} evaluation groups')
    print(f'Reviewed splits: {splits.count("development")} development cases, {splits.count("held_out")} held-out cases; incident members coassigned')
    for label in ('retrieve_full', 'exclude'):
        print(f'Reviewed stage {label}: {sum(cases[key][4] == label for key in selected)} cases')
    print('retrieve_full means acquisition required only; it is not a good-story or publication judgment. Pending Sol signoff.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('manifests', nargs='*', type=Path, help='optional manifests; defaults to all increments')
    parser.add_argument('--reviewed', type=Path, help='validate an additive reviewed selection proposal')
    args = parser.parse_args()
    paths = args.manifests or sorted((ROOT / 'fixtures/editorial-calibration').glob('t401-increment-v*.json'))
    if not paths:
        parser.error('no manifests found')
    try:
        validate(paths, args.reviewed)
    except (ValueError, OSError, json.JSONDecodeError) as exc:
        print(f'Validation failed: {exc}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
