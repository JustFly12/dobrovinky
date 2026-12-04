#!/usr/bin/env python3
"""Score recorded screening decisions with the frozen T-401 offline benchmark."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import runpy
import sys
from typing import NamedTuple

FIXTURES = Path(__file__).resolve().parents[2] / 'fixtures/editorial-calibration'
SCHEMA = 't402-screening-results-v1'
SPLITS = ('development', 'held_out')
KINDS = ('recorded', 'synthetic')

# Exact bytes at selection commit 521ae4d, accepted in 302063c.
INCREMENT_SHA256 = (
    'd7cc028cae7632d76acf871facf973e223549d720764500b415819830386948e',
    'b3bfe2a6e5df2189fffcc157d98c164ffda1b9a114e65d7db380cadca6db8f44',
    '282284b96dccd8024234806ae748a9969eaee8067f1f7cd8a3763cbd97c77403',
    '8a81588c988627bb744dff0af008f4cf71d0de9d6f8ba3d2e539c26bd44eb5e7',
    '75b30c72272807c2b4cabea51a75880e73432e713ca2950a9ce533bd91961ab0',
    'fd3c63e2c51e048a397de34c0d2f9e74f0772301d721550cec4412710dfdbde7',
    'def2324acbd50ce7ecd8bb2a6c54c38d49703127ea0d39d95e0d08844e1a55b6',
    '6ebea80867f2a92a2cb192a5c47194007086834fd6c25b23ad82044c11ea9217',
    '2673639207128c2a90281ad7e4be8e01536bc34d67dd8ddf326bfb8250e1b402',
    '733b8516ebb7dab0783d77f9444729427e095e4a22aa6b7d1ade01e8aec6b3b6',
    'f81b27f07309025b89635a1afede05f29d6ad10b17c1904598592ba7132067de',
    '128ec44a3c208e2a053162fd8f0795561ad06fac9aed427292b70a6d85c06e14',
)
OVERLAY = 't401-reviewed-selection-v1.json'
OVERLAY_SHA256 = '7243805d4ad176e9c1d745d72d45b82b7e8729148adf4b6d3e3b72895a761d8f'
STAGE_EVIDENCE = {
    'sample_summary': ('summary', 'item_sha256'),
    'replay_feed_summary': ('summary', 'item_sha256'),
    'publisher_full_story': ('full', 'body_sha256'),
}
OUTCOMES = {
    'summary': ('retrieve_full', 'exclude', 'hold'),
    'full': ('editorial_pass', 'exclude', 'hold'),
}


class Case(NamedTuple):
    evidence_sha256: str
    stage: str
    expected: str
    hard_negative: bool
    evaluation_group: str


def pinned_json(name, expected_hash):
    data = (FIXTURES / name).read_bytes()
    if hashlib.sha256(data).hexdigest() != expected_hash:
        raise ValueError(f'{name}: frozen SHA-256 mismatch')
    return json.loads(data)


def frozen_cases(split):
    # The validator's filename is a public CLI, so load its helpers by path.
    validator = runpy.run_path(str(Path(__file__).with_name('validate-calibration.py')))
    rows = {}
    for version, sha256 in enumerate(INCREMENT_SHA256, 1):
        name = f't401-increment-v{version}.json'
        for number, row in enumerate(pinned_json(name, sha256)['rows'], 1):
            if row['type'] != 'desk_snapshot':
                rows[name, number] = row
    membership = validator['reviewed_membership'](
        pinned_json(OVERLAY, OVERLAY_SHA256),
        {key: validator['case_membership'](row) for key, row in rows.items()},
    )
    selected = {}
    for key, (assigned_split, evaluation_group) in membership.items():
        if assigned_split == split:
            row = rows[key]
            stage, evidence_field = STAGE_EVIDENCE[row['type']]
            selected[row['group_sha256']] = Case(
                row[evidence_field], stage, row['label'], row['hard_negative'], evaluation_group,
            )
    return selected


def unique_json_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('duplicate JSON key')
        result[key] = value
    return result


def load_results(path, split, cases):
    envelope = json.loads(path.read_text(encoding='utf-8'), object_pairs_hook=unique_json_object)
    if (not isinstance(envelope, dict)
            or set(envelope) != {'schema', 'kind', 'split', 'run_id', 'configuration_sha256', 'results'}
            or envelope['schema'] != SCHEMA or envelope['kind'] not in KINDS
            or not isinstance(envelope['results'], list)):
        raise ValueError('invalid result envelope')
    if envelope['split'] != split:
        raise ValueError('result envelope split mismatch')
    run_id = envelope['run_id']
    config = envelope['configuration_sha256']
    if not isinstance(run_id, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,99}', run_id):
        raise ValueError('invalid run ID')
    if not isinstance(config, str) or not re.fullmatch(r'[a-f0-9]{64}', config):
        raise ValueError('invalid configuration SHA-256')
    observed = {}
    for number, record in enumerate(envelope['results'], 1):
        location = f'result {number}'
        if not isinstance(record, dict) or set(record) != {'group_sha256', 'evidence_sha256', 'stage', 'outcome'}:
            raise ValueError(f'{location}: invalid result fields')
        group = record['group_sha256']
        if not isinstance(group, str) or group not in cases:
            raise ValueError(f'{location}: outside selected split')
        if group in observed:
            raise ValueError(f'{location}: duplicate result')
        case = cases[group]
        if record['evidence_sha256'] != case.evidence_sha256:
            raise ValueError(f'{location}: evidence digest mismatch')
        if record['stage'] != case.stage:
            raise ValueError(f'{location}: stage mismatch')
        if record['outcome'] not in OUTCOMES[case.stage]:
            raise ValueError(f'{location}: invalid stage outcome')
        observed[group] = record['outcome']
    return envelope, observed


def coverage(cases, observed):
    groups = {case.evaluation_group for case in cases.values()}
    incomplete_groups = {case.evaluation_group for group, case in cases.items() if group not in observed}
    return {
        'cases': {'observed': len(cases.keys() & observed.keys()), 'total': len(cases)},
        'evaluation_groups': {'complete': len(groups - incomplete_groups), 'total': len(groups)},
    }


def stage_report(cases, observed, stage):
    stage_cases = {group: case for group, case in cases.items() if case.stage == stage}
    negatives = {group: case for group, case in stage_cases.items() if case.hard_negative}
    counts = Counter((case.expected, observed[group])
                     for group, case in stage_cases.items() if group in observed)
    negative_outcomes = Counter(observed[group] for group in negatives if group in observed)
    expected_totals = Counter(case.expected for case in stage_cases.values())
    report = {
        'observed': sum(counts.values()),
        'total': len(stage_cases),
        'missing': [
            {'group_sha256': group, 'evidence_sha256': case.evidence_sha256,
             'evaluation_group': case.evaluation_group}
            for group, case in sorted(stage_cases.items()) if group not in observed
        ],
        'by_expected': {
            expected: {'total': total, 'outcomes': {outcome: counts[expected, outcome] for outcome in OUTCOMES[stage]}}
            for expected, total in sorted(expected_totals.items())
        },
        'hard_negatives': {
            **coverage(negatives, observed),
            'outcomes': {outcome: negative_outcomes[outcome] for outcome in OUTCOMES[stage]},
        },
    }
    if stage == 'summary':
        report['exclusion_misses'] = counts['exclude', 'retrieve_full']
    else:
        report['excluded_story_editorial_passes'] = counts['exclude', 'editorial_pass']
    return report


def headline_targets(split, kind, complete):
    if not complete:
        return {'status': 'insufficient_coverage'}
    if kind == 'synthetic':
        return {'status': 'synthetic_only'}
    if split == 'development':
        return {'status': 'development_only'}
    return {
        'status': 'unsupported_by_benchmark',
        'zero_hard_negative_accepts': 'Summary negatives have acquisition labels only.',
        'stressful_leakage': 'The benchmark lacks complete editorial and release outcomes.',
        'good_item_acceptance': 'The benchmark lacks a frozen denominator of eligible full stories.',
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--split', choices=SPLITS, required=True)
    parser.add_argument('results', type=Path, help='local normalized stage-result JSON')
    args = parser.parse_args()
    try:
        cases = frozen_cases(args.split)
        envelope, observed = load_results(args.results, args.split, cases)
    except (OSError, ValueError, RecursionError) as exc:
        print(f'Evaluation rejected: {exc}', file=sys.stderr)
        return 1
    report = {
        'schema': 't402-screening-report-v1',
        'benchmark': 'T-401 signoff 302063c',
        'selection_sha256': OVERLAY_SHA256,
        'split': args.split,
        'kind': envelope['kind'],
        'run_id': envelope['run_id'],
        'configuration_sha256': envelope['configuration_sha256'],
        **coverage(cases, observed),
        'hard_negatives': coverage({group: case for group, case in cases.items() if case.hard_negative}, observed),
        'stages': {stage: stage_report(cases, observed, stage) for stage in OUTCOMES},
        'headline_targets': headline_targets(args.split, envelope['kind'], len(observed) == len(cases)),
    }
    print(json.dumps(report, indent=2))
    return 0


if __name__ == '__main__':
    sys.exit(main())
