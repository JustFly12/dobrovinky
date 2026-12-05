#!/usr/bin/env python3
"""Check claim labels against the two-story T-403 offline diagnostic."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / 'fixtures/editorial-calibration/t403-fidelity-v1.json'
FIXTURE_SHA256 = 'f93e8ba13f1ce71d9db2e8250ead72f8653f30216cc403d23f4b49dfd5ce6651'
RECEIPT_SCHEMA = 't403-fidelity-receipt-v1'
LABELS = ('flagged', 'unflagged', 'unresolved')
EXTRACT_PARAGRAPH_METADATA = """
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import article from './lib/ingestion/article.ts';
import sources from './lib/ingestion/sources.ts';
const route = sources.pilots.find(pilot => pilot.publisher.id === 'reasons-to-be-cheerful');
const { original } = article.extractArticle(readFileSync(0), new URL(process.argv[1]), route);
const digest = createHash('sha256').update(JSON.stringify(original.paragraphs)).digest('hex');
process.stdout.write(JSON.stringify({ digest, count: original.paragraphs.length }));
"""


def digest(data):
    return hashlib.sha256(data).hexdigest()


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('duplicate JSON key')
        result[key] = value
    return result


def read_json(data):
    return json.loads(data.decode('utf-8'), object_pairs_hook=unique_object)


def load_fixture():
    data = FIXTURE.read_bytes()
    if digest(data) != FIXTURE_SHA256:
        raise ValueError('diagnostic fixture SHA-256 mismatch')
    return read_json(data)


def binding_rows(fixture):
    rows = {}
    for case in fixture['cases']:
        rows[case['id']] = {
            'case_id': case['id'],
            'group': case['group'],
            'origin': case['origin'],
            'bindings': {
                role: {**binding, 'sha256': fixture['evidence'][binding['evidence_id']]['sha256']}
                for role, binding in case['bindings'].items()
            },
        }
    return rows


def receipt_labels(receipt, rows):
    fields = {'schema', 'receipt_id', 'configuration_sha256', 'cases'}
    if (not isinstance(receipt, dict) or set(receipt) != fields
            or receipt['schema'] != RECEIPT_SCHEMA or not isinstance(receipt['cases'], list)):
        raise ValueError('invalid receipt envelope')
    if receipt['configuration_sha256'] != FIXTURE_SHA256:
        raise ValueError('receipt configuration SHA-256 mismatch')
    receipt_id = receipt['receipt_id']
    if not isinstance(receipt_id, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,99}', receipt_id):
        raise ValueError('invalid receipt ID')

    labels = {}
    for number, row in enumerate(receipt['cases'], 1):
        if not isinstance(row, dict) or set(row) != {'case_id', 'group', 'origin', 'bindings', 'label'}:
            raise ValueError(f'row {number}: invalid case fields')
        case_id = row['case_id']
        if not isinstance(case_id, str) or case_id not in rows:
            raise ValueError(f'row {number}: unknown case')
        if case_id in labels:
            raise ValueError(f'{case_id}: duplicate case')
        bound = rows[case_id]
        if (row['group'], row['origin']) != (bound['group'], bound['origin']):
            raise ValueError(f'{case_id}: group or origin mismatch')
        if row['bindings'] != bound['bindings']:
            raise ValueError(f'{case_id}: evidence binding mismatch')
        if row['label'] not in LABELS:
            raise ValueError(f'{case_id}: invalid claim label')
        labels[case_id] = row['label']
    return labels


def sqlite_response(path, usage_id):
    connection = sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True)
    try:
        rows = connection.execute(
            'SELECT response_json FROM editorial_model_result WHERE usage_id = ?', (usage_id,),
        ).fetchall()
    finally:
        connection.close()
    if len(rows) != 1 or not isinstance(rows[0][0], str):
        raise ValueError('expected one stored response')
    return rows[0][0].encode('utf-8')


def publisher_paragraphs(data, artifact):
    process = subprocess.run(
        ['node', '--import', 'tsx', '--input-type=module', '-e',
         EXTRACT_PARAGRAPH_METADATA, artifact['url']],
        cwd=ROOT, input=data, capture_output=True, check=True, timeout=30,
    )
    metadata = read_json(process.stdout)
    if metadata['digest'] != artifact['paragraphs_sha256']:
        raise ValueError('extracted paragraphs SHA-256 mismatch')
    # Only pointer availability crosses the extractor boundary.
    return {'paragraphs': [True] * metadata['count']}


def counterfactual(base):
    perex, substitutions = re.subn(r'(?<![0-9])97(?= procent\b)', '7', base['perex'])
    if substitutions != 1:
        raise ValueError('expected one outcome figure in the bound perex')
    variant = {**base, 'perex': perex}
    return json.dumps(variant, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')


class Evidence:
    def __init__(self, artifacts):
        self.artifacts = artifacts
        self.checked = {}

    def load(self, evidence_id):
        if evidence_id not in self.checked:
            self.checked[evidence_id] = self.verify(evidence_id)
        return self.checked[evidence_id]

    def verify(self, evidence_id):
        artifact = self.artifacts[evidence_id]
        kind = artifact['kind']
        try:
            if kind == 'synthetic-perex':
                data = counterfactual(self.load(artifact['base']))
            elif kind == 'sqlite-response':
                data = sqlite_response(ROOT / artifact['path'], artifact['usage_id'])
            else:
                data = (ROOT / artifact['path']).read_bytes()
        except (OSError, sqlite3.Error) as error:
            raise ValueError(f'{evidence_id}: private evidence unavailable') from error
        if digest(data) != artifact['sha256']:
            raise ValueError(f'{evidence_id}: evidence SHA-256 mismatch')
        try:
            if kind == 'publisher-html':
                return publisher_paragraphs(data, artifact)
            return read_json(data)
        except (ValueError, OSError, subprocess.SubprocessError) as error:
            raise ValueError(f'{evidence_id}: evidence parsing or extraction failed') from error

    def validate(self, row):
        for binding in row['bindings'].values():
            evidence_id = binding['evidence_id']
            record = self.load(evidence_id)
            for pointer in binding['pointers']:
                if not has_pointer(record, pointer):
                    raise ValueError(f'{evidence_id}: missing claim pointer {pointer}')


def has_pointer(record, pointer):
    try:
        # The fixture uses plain object keys and zero-based array indices.
        for key in pointer.split('/')[1:]:
            record = record[int(key)] if isinstance(record, list) else record[key]
        return isinstance(record, (str, bool))
    except (IndexError, KeyError, TypeError, ValueError):
        return False


def tally(cases, labels):
    resolved = [case for case in cases if labels.get(case['id']) in ('flagged', 'unflagged')]
    counts = Counter((case['expected'], labels[case['id']]) for case in resolved)
    totals = Counter(case['expected'] for case in cases)
    return {
        'total': len(cases),
        'submitted': sum(case['id'] in labels for case in cases),
        'resolved': len(resolved),
        'missing': [case['id'] for case in cases if case['id'] not in labels],
        'unresolved': [case['id'] for case in cases if labels.get(case['id']) == 'unresolved'],
        'material_errors_total': totals['material_error'],
        'material_errors_resolved': counts['material_error', 'flagged'] + counts['material_error', 'unflagged'],
        'material_errors_flagged': counts['material_error', 'flagged'],
        'material_errors_missed': counts['material_error', 'unflagged'],
        'supported_claims_total': totals['supported'],
        'supported_claims_resolved': counts['supported', 'flagged'] + counts['supported', 'unflagged'],
        'supported_claims_flagged': counts['supported', 'flagged'],
    }


def group_report(fixture, labels):
    groups = {}
    for group_id, group in fixture['groups'].items():
        candidates = {}
        for case in fixture['cases']:
            if case['group'] == group_id:
                candidate = case['bindings']['candidate']['evidence_id']
                origin = case['origin']
                candidates.setdefault(candidate, {}).setdefault(origin, []).append(case)
        groups[group_id] = {
            **group,
            'candidates': {
                candidate: {origin: tally(cases, labels) for origin, cases in by_origin.items()}
                for candidate, by_origin in candidates.items()
            },
        }
    return groups


def evaluate(input_path, template):
    fixture = load_fixture()
    rows = binding_rows(fixture)
    if template:
        return {
            'schema': RECEIPT_SCHEMA,
            'receipt_id': 'edit-me',
            'configuration_sha256': FIXTURE_SHA256,
            'cases': [{**row, 'label': 'unresolved'} for row in rows.values()],
        }
    data = input_path.read_bytes()
    receipt = read_json(data)
    labels = receipt_labels(receipt, rows)
    evidence = Evidence(fixture['evidence'])
    for case_id in labels:
        evidence.validate(rows[case_id])
    return {
        'scope': 'two_story_claim_diagnostic',
        'label_status': fixture['label_status'],
        'receipt_id': receipt['receipt_id'],
        'receipt_sha256': digest(data),
        'configuration_sha256': FIXTURE_SHA256,
        'groups': group_report(fixture, labels),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('receipt', nargs='?', type=Path, help='normalized private JSON receipt')
    mode.add_argument('--template', action='store_true', help='print claim bindings without reading private evidence')
    args = parser.parse_args()
    try:
        result = evaluate(args.receipt, args.template)
    except (json.JSONDecodeError, UnicodeDecodeError):
        print('invalid UTF-8 JSON', file=sys.stderr)
        return 2
    except (OSError, ValueError) as error:
        print(error, file=sys.stderr)
        return 2
    print(json.dumps(result, indent=2))
    return 0


if __name__ == '__main__':
    sys.exit(main())
