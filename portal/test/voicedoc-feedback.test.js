'use strict';
const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.VOICEDOC_MOCK = 'true';
process.env.CONFIG_SERVICE_URL = 'http://config.test/api/';

const flags = require('../services/voicedoc/flags');
const openmrs = require('../services/voicedoc/openmrs');
const service = require('../services/voicedoc.service');
const controller = require('../controllers/voicedoc.controller');

const published = (section, voice) => ({ ai_llm_voice_transcript_section: section, ai_llm_voice_transcript: voice });

function fakeRes() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

describe('shadow_mode flag parsing', () => {
  test('toBool variants', () => {
    for (const v of [true, 1, '1', 'true', ' TRUE ']) assert.equal(flags.parseFlags(published(true, { shadow_mode: v })).shadow_mode, true, String(v));
    for (const v of [false, 0, '0', 'false', '', null, undefined, 2, {}, []]) assert.equal(flags.parseFlags(published(true, { shadow_mode: v })).shadow_mode, false, String(v));
  });

  test('missing key, stringified JSON config and malformed config', () => {
    assert.equal(flags.parseFlags(published(true, {})).shadow_mode, false);
    assert.equal(flags.parseFlags(published(true, JSON.stringify({ shadow_mode: 'true' }))).shadow_mode, true);
    assert.equal(flags.parseFlags(published(true, JSON.stringify({ shadow_mode: 0 }))).shadow_mode, false);
    assert.equal(flags.parseFlags(published(true, '{broken')).shadow_mode, false);
    assert.equal(flags.parseFlags(null).shadow_mode, false);
  });

  describe('isShadowMode', () => {
    const realFetch = global.fetch;
    beforeEach(() => { flags.reset(); flags.setShadowOverride(null); });
    afterEach(() => { global.fetch = realFetch; flags.reset(); });

    test('needs the section and the flag', async () => {
      global.fetch = async () => ({ ok: true, json: async () => published(true, { shadow_mode: 'true' }) });
      assert.equal(await flags.isShadowMode(), true);
      flags.reset();
      global.fetch = async () => ({ ok: true, json: async () => published(false, { shadow_mode: true }) });
      assert.equal(await flags.isShadowMode(), false);
      flags.reset();
      global.fetch = async () => ({ ok: true, json: async () => published(true, { shadow_mode: '0' }) });
      assert.equal(await flags.isShadowMode(), false);
    });

    test('is false when the config is unreachable', async () => {
      global.fetch = async () => { throw new Error('down'); };
      assert.equal(await flags.isShadowMode(), false);
    });
  });
});

describe('note prefix', () => {
  const P = 'AI generated summary:';

  test('adds the prefix once', () => {
    assert.equal(openmrs.noteText('Fever for 3 days'), `${P}\nFever for 3 days`);
    assert.equal(openmrs.noteText(`${P}\nFever`), `${P}\nFever`);
    assert.equal(openmrs.noteText(`${P} Fever`), `${P}\nFever`);
    assert.equal(openmrs.noteText(openmrs.noteText('x')), `${P}\nx`);
    assert.equal(openmrs.noteText('  padded \n'), `${P}\npadded`);
  });

  test('null, empty, whitespace and bare prefix give an empty value', () => {
    for (const v of [null, undefined, '', '   ', P, `${P}\n  `]) assert.equal(openmrs.noteText(v), '', String(v));
  });

  test('objects and other types never throw', () => {
    assert.equal(openmrs.noteText({ a: 1 }), `${P}\n{"a":1}`);
    assert.equal(openmrs.noteText([]), `${P}\n[]`);
    assert.equal(openmrs.noteText(42), `${P}\n42`);
    const circular = {};
    circular.self = circular;
    assert.equal(openmrs.noteText(circular), '');
  });

  test('upsertNote writes the prefixed value on create and update, and skips empty', async () => {
    const calls = [];
    openmrs.setHttp({
      get: async () => ({ data: { uuid: 'obs-1', voided: false } }),
      post: async (url, body) => { calls.push([url, body]); return { data: { uuid: 'obs-1' } }; },
    });
    try {
      await openmrs.upsertNote({ patientUuid: 'p', encounterUuid: 'e', value: 'hello', obsUuid: null });
      await openmrs.upsertNote({ patientUuid: 'p', encounterUuid: 'e', value: `${P}\nhello`, obsUuid: 'obs-1' });
      const skipped = await openmrs.upsertNote({ patientUuid: 'p', encounterUuid: 'e', value: null, obsUuid: null });
      assert.equal(calls.length, 2);
      assert.equal(calls[0][1].value, `${P}\nhello`);
      assert.deepEqual(calls[1][1], { value: `${P}\nhello` });
      assert.equal(skipped.skipped, true);
    } finally {
      openmrs.setHttp(null);
    }
  });
});

describe('saveNote shadow mode', () => {
  let rows;
  let posted;
  const model = {
    async findAll() { return []; },
    async update(values, { where }) { Object.assign(rows.get(where.id), values); },
    async findByPk(id) { const r = rows.get(Number(id)); return r ? { get: () => ({ ...r }) } : null; },
  };

  beforeEach(() => {
    rows = new Map([[1, { id: 1, visit_id: 'v1', patient_id: 'p1', status: 'done', recording_name: 'MR-p1_v1 x' }]]);
    posted = [];
    service.setModel(model);
    openmrs.setHttp({
      get: async (url) => (url.includes('/visit/') ? { data: { encounters: [{ uuid: 'enc', voided: false, encounterDatetime: '2026-11-04T10:00:00Z', encounterType: { uuid: openmrs.VISIT_NOTE_ENCOUNTER_TYPES[0] } }] } } : { data: {} }),
      post: async (url, body) => { posted.push([url, body]); return { data: { uuid: 'obs-9' } }; },
    });
    flags.setNoteOverride(async () => true);
  });

  afterEach(() => {
    service.setModel(null);
    openmrs.setHttp(null);
    flags.setNoteOverride(async () => false);
    flags.setShadowOverride(null);
  });

  test('shadow on: no OpenMRS write, note_status shadow', async () => {
    flags.setShadowOverride(async () => true);
    await service.saveNote(rows.get(1), 'Fever');
    assert.equal(rows.get(1).note_status, 'shadow');
    assert.equal(posted.length, 0);
  });

  test('shadow off: note written with the prefix', async () => {
    flags.setShadowOverride(async () => false);
    await service.saveNote(rows.get(1), 'Fever');
    assert.equal(rows.get(1).note_status, 'saved');
    assert.equal(posted[0][1].value, 'AI generated summary:\nFever');
  });

  test('shadow on but autofill off stays disabled', async () => {
    flags.setShadowOverride(async () => true);
    flags.setNoteOverride(async () => false);
    await service.saveNote(rows.get(1), 'Fever');
    assert.equal(rows.get(1).note_status, 'disabled');
  });

  test('empty or non-string summary records empty and does not throw', async () => {
    flags.setShadowOverride(async () => false);
    for (const v of [null, '', '  ', undefined]) {
      await service.saveNote(rows.get(1), v);
      assert.equal(rows.get(1).note_status, 'empty', String(v));
    }
    await service.saveNote(rows.get(1), { overall: 'x' });
    assert.equal(rows.get(1).note_status, 'saved');
    assert.match(posted[0][1].value, /^AI generated summary:\n\{/);
    assert.equal(posted.length, 1);
  });
});

function feedbackModel() {
  const rows = [];
  return {
    rows,
    async create(values) { const row = { id: rows.length + 1, created_at: new Date(Date.UTC(2026, 11, 1, 10, 0, rows.length)), ...values }; rows.push(row); return { ...row }; },
    async findAll({ where }) {
      return rows.filter((r) => r.visit_id === where.visit_id).sort((a, b) => b.created_at - a.created_at || b.id - a.id).map((r) => ({ get: () => ({ ...r }) }));
    },
  };
}

function transcriptModel(list) {
  return {
    calls: [],
    async findByPk(id) { const r = list.find((x) => x.id === Number(id)); return r ? { get: () => ({ ...r }) } : null; },
    async findOne({ where }) { const r = list.find((x) => x.note_obs_uuid === where.note_obs_uuid); return r ? { get: () => ({ ...r }) } : null; },
    async findAll(opts) {
      this.calls.push(opts);
      return [];
    },
    async count() { return 0; },
  };
}

describe('feedback', () => {
  let fb;
  let tm;

  beforeEach(() => {
    fb = feedbackModel();
    tm = transcriptModel([{ id: 5, visit_id: 'v1', note_obs_uuid: 'obs-5', patient_id: 'p1' }]);
    service.setModel(tm);
    service.setFeedbackModel(fb);
    service.setChunkModel({ async findAll() { return []; } });
    flags.setSectionOverride(async () => true);
    openmrs.setHttp({ get: async () => ({ data: {} }) });
  });

  afterEach(() => {
    service.setModel(null);
    service.setFeedbackModel(null);
    service.setChunkModel(null);
    flags.setSectionOverride(null);
    openmrs.setHttp(null);
  });

  test('stores feedback and returns the id', async () => {
    const out = await service.saveFeedback({ visitUuid: 'v1', transcriptId: 5, rating: 'flag', reason: 'incorrect', comment: ' wrong dose ' }, 'user-1');
    assert.deepEqual(out, { id: 1 });
    assert.deepEqual(fb.rows[0], { ...fb.rows[0], visit_id: 'v1', call_transcript_id: 5, rating: 'flag', reason: 'incorrect', comment: 'wrong dose', user_uuid: 'user-1', note_obs_uuid: null });
  });

  test('resolves the transcript by noteObsUuid when transcriptId is missing', async () => {
    await service.saveFeedback({ visitUuid: 'v1', noteObsUuid: 'obs-5', rating: 'helpful' }, 'u');
    assert.equal(fb.rows[0].call_transcript_id, 5);
    assert.equal(fb.rows[0].note_obs_uuid, 'obs-5');
  });

  test('unknown noteObsUuid or transcriptId stores a null link', async () => {
    await service.saveFeedback({ visitUuid: 'v1', noteObsUuid: 'nope', rating: 'helpful' }, 'u');
    await service.saveFeedback({ visitUuid: 'v1', transcriptId: 999, rating: 'helpful' }, 'u');
    await service.saveFeedback({ visitUuid: 'v1', rating: 'helpful' }, 'u');
    assert.deepEqual(fb.rows.map((r) => r.call_transcript_id), [null, null, null]);
  });

  test('missing user is stored as null', async () => {
    await service.saveFeedback({ visitUuid: 'v1', rating: 'helpful' }, undefined);
    assert.equal(fb.rows[0].user_uuid, null);
  });

  test('invalid bodies are 400 and nothing is stored', async () => {
    const bad = [
      undefined, null, [], 'x', {},
      { visitUuid: 'v1' },
      { visitUuid: 'v1', rating: 'bad' },
      { visitUuid: 'v1', rating: 'FLAG' },
      { visitUuid: 'v1', rating: 5 },
      { rating: 'flag' },
      { visitUuid: '', rating: 'flag' },
      { visitUuid: 7, rating: 'flag' },
      { visitUuid: 'v1', rating: 'flag', reason: 'nope' },
      { visitUuid: 'v1', rating: 'flag', comment: 'x'.repeat(1001) },
      { visitUuid: 'v1', rating: 'flag', comment: 5 },
      { visitUuid: 'v1', rating: 'flag', noteObsUuid: 5 },
      { visitUuid: 'v1', rating: 'flag', transcriptId: 'abc' },
      { visitUuid: 'v1', rating: 'flag', transcriptId: 0 },
      { visitUuid: 'v1', rating: 'flag', transcriptId: {} },
      { visitUuid: 'v'.repeat(37), rating: 'flag' },
    ];
    for (const body of bad) {
      await assert.rejects(service.saveFeedback(body, 'u'), { status: 400 }, JSON.stringify(body));
    }
    assert.equal(fb.rows.length, 0);
  });

  test('comment of exactly 1000 characters is accepted; blank reason and comment become null', async () => {
    await service.saveFeedback({ visitUuid: 'v1', rating: 'flag', comment: 'x'.repeat(1000) }, 'u');
    await service.saveFeedback({ visitUuid: 'v1', rating: 'flag', reason: '', comment: '   ' }, 'u');
    assert.equal(fb.rows[0].comment.length, 1000);
    assert.equal(fb.rows[1].reason, null);
    assert.equal(fb.rows[1].comment, null);
  });

  test('403 VOICEDOC_DISABLED when the section is off', async () => {
    flags.setSectionOverride(async () => false);
    await assert.rejects(service.saveFeedback({ visitUuid: 'v1', rating: 'flag' }, 'u'), { status: 403, code: 'VOICEDOC_DISABLED' });
    assert.equal(fb.rows.length, 0);
  });

  test('controller answers 201, 400 and 403 with the documented bodies', async () => {
    let res = fakeRes();
    await controller.saveFeedback({ body: { visitUuid: 'v1', rating: 'flag' }, user: { data: { userId: 'u-1' } } }, res);
    assert.equal(res.statusCode, 201);
    assert.deepEqual(res.body, { success: true, data: { id: 1 } });
    assert.equal(fb.rows[0].user_uuid, 'u-1');
    res = fakeRes();
    await controller.saveFeedback({ body: { visitUuid: 'v1' } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.success, false);
    flags.setSectionOverride(async () => false);
    res = fakeRes();
    await controller.saveFeedback({ body: { visitUuid: 'v1', rating: 'flag' } }, res);
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, 'VOICEDOC_DISABLED');
  });

  test('detail lists all feedback of the visit newest first, empty when none, empty when the model throws', async () => {
    await service.saveFeedback({ visitUuid: 'v1', transcriptId: 5, rating: 'flag', reason: 'missing' }, 'a');
    await service.saveFeedback({ visitUuid: 'v2', rating: 'helpful' }, 'b');
    await service.saveFeedback({ visitUuid: 'v1', noteObsUuid: 'obs-5', rating: 'helpful', comment: 'good' }, 'c');
    const detail = await service.getTranscript('5');
    assert.deepEqual(detail.feedback.map((f) => f.id), [3, 1]);
    assert.deepEqual(Object.keys(detail.feedback[0]).sort(), ['comment', 'createdAt', 'id', 'rating', 'reason', 'userUuid']);
    assert.equal(detail.feedback[0].userUuid, 'c');
    assert.equal(detail.feedback[0].reason, null);
    fb.rows.length = 0;
    assert.deepEqual((await service.getTranscript('5')).feedback, []);
    service.setFeedbackModel({ findAll: async () => { throw new Error('no table'); } });
    assert.deepEqual((await service.getTranscript('5')).feedback, []);
  });
});

function groupModel(all) {
  const model = {
    calls: [],
    async count({ where }) {
      return new Set(all.filter((r) => !where.source || r.source === where.source).map((r) => r.visit_id)).size;
    },
    async findAll(opts) {
      model.calls.push(opts);
      const filtered = all.filter((r) => !opts.where.source || r.source === opts.where.source);
      if (opts.group) {
        const map = new Map();
        for (const r of filtered) {
          const g = map.get(r.visit_id) || { visit_id: r.visit_id, latest_started_at: r.started_at, attempts: 0 };
          g.attempts++;
          if (r.started_at > g.latest_started_at) g.latest_started_at = r.started_at;
          map.set(r.visit_id, g);
        }
        const groups = [...map.values()].sort((a, b) => b.latest_started_at - a.latest_started_at || (a.visit_id < b.visit_id ? 1 : -1));
        return groups.slice(opts.offset, opts.offset + opts.limit);
      }
      const ids = Object.getOwnPropertySymbols(opts.where.visit_id).map((s) => opts.where.visit_id[s])[0];
      return filtered.filter((r) => ids.includes(r.visit_id)).sort((a, b) => b.started_at - a.started_at || b.id - a.id).map((r) => ({ get: () => ({ ...r }) }));
    },
  };
  return model;
}

const row = (id, visit, minute, extra = {}) => ({
  id, visit_id: visit, patient_id: 'patient-1', doctor_id: 'provider-doc', chw_id: null, source: 'webapp', status: 'done',
  chunks_received: 1, chunks_uploaded: 1, chunks_failed: 0, started_at: new Date(Date.UTC(2026, 11, 1, 10, minute)), ended_at: null,
  transcript_preview: 'hi', has_summary: 1, ...extra,
});

describe('groupBy=visit', () => {
  let model;

  beforeEach(() => {
    openmrs.clearCaches();
    openmrs.setHttp({
      get: async (url) => {
        if (url.includes('/patient/')) return { data: { person: { display: 'Asha Rao' }, identifiers: [{ identifier: 'IH-1', preferred: true }] } };
        if (url.includes('/provider/')) return { data: { person: { display: 'Dr Mehta' } } };
        throw Object.assign(new Error('404'), { response: { status: 404 } });
      },
    });
    model = groupModel([
      row(1, 'va', 1), row(2, 'va', 30), row(3, 'vb', 10, { source: 'mobile' }), row(4, 'vc', 20), row(5, 'vc', 21, { source: 'mobile' }), row(6, 'va', 5),
    ]);
    service.setModel(model);
  });

  afterEach(() => {
    service.setModel(null);
    openmrs.setHttp(null);
    openmrs.clearCaches();
  });

  test('invalid groupBy is 400, absent or blank keeps the flat list', async () => {
    for (const v of ['visits', 'patient', 'VISITX', 5]) {
      await assert.rejects(service.listTranscripts({ groupBy: v }), { status: 400 }, String(v));
    }
    const res = fakeRes();
    await controller.listTranscripts({ query: { groupBy: 'nope' } }, res);
    assert.equal(res.statusCode, 400);
  });

  test('groups attempts per visit, newest first, visits by latest attempt', async () => {
    const data = await service.listTranscripts({ groupBy: 'visit' });
    assert.equal(data.total, 3);
    assert.equal(data.page, 1);
    assert.equal(data.limit, 10);
    assert.deepEqual(data.items.map((g) => g.visitUuid), ['va', 'vc', 'vb']);
    const va = data.items[0];
    assert.deepEqual(Object.keys(va).sort(), ['attempts', 'doctorName', 'items', 'latestStartedAt', 'patientIdentifier', 'patientName', 'patientUuid', 'visitUuid']);
    assert.equal(va.attempts, 3);
    assert.deepEqual(va.items.map((i) => i.id), [2, 6, 1]);
    assert.equal(va.latestStartedAt, va.items[0].startedAt);
    assert.equal(va.patientName, 'Asha Rao');
    assert.equal(va.patientIdentifier, 'IH-1');
    assert.equal(va.doctorName, 'Dr Mehta');
    assert.ok('transcriptPreview' in va.items[0]);
  });

  test('paginates by visit, with attempts of one visit never split', async () => {
    const p1 = await service.listTranscripts({ groupBy: 'visit', limit: '1', page: '1' });
    const p2 = await service.listTranscripts({ groupBy: 'visit', limit: '1', page: '2' });
    const p3 = await service.listTranscripts({ groupBy: 'visit', limit: '1', page: '3' });
    const p4 = await service.listTranscripts({ groupBy: 'visit', limit: '1', page: '4' });
    assert.deepEqual([p1, p2, p3].map((p) => p.items[0].visitUuid), ['va', 'vc', 'vb']);
    assert.equal(p1.items[0].items.length, 3);
    assert.equal(p1.total, 3);
    assert.deepEqual(p4.items, []);
    assert.equal(p4.total, 3);
  });

  test('source filter applies to groups and attempts', async () => {
    const data = await service.listTranscripts({ groupBy: 'visit', source: 'mobile' });
    assert.equal(data.total, 2);
    assert.deepEqual(data.items.map((g) => [g.visitUuid, g.attempts]), [['vc', 1], ['vb', 1]]);
    await assert.rejects(service.listTranscripts({ groupBy: 'visit', source: 'desktop' }), { status: 400 });
  });

  test('blank visit id still forms a group', async () => {
    service.setModel(groupModel([row(1, '', 5), row(2, 'va', 10)]));
    const data = await service.listTranscripts({ groupBy: 'visit' });
    assert.equal(data.total, 2);
    assert.deepEqual(data.items.map((g) => [g.visitUuid, g.attempts]), [['va', 1], ['', 1]]);
  });

  test('empty result', async () => {
    service.setModel(groupModel([]));
    assert.deepEqual(await service.listTranscripts({ groupBy: 'visit' }), { items: [], total: 0, page: 1, limit: 10 });
  });

  test('limit is capped like the flat list', async () => {
    await service.listTranscripts({ groupBy: 'visit', limit: '500' });
    assert.equal(model.calls[0].limit, 50);
    await assert.rejects(service.listTranscripts({ groupBy: 'visit', limit: '0' }), { status: 400 });
  });

  test('name enrichment failure still returns groups', async () => {
    openmrs.clearCaches();
    openmrs.setHttp({ get: async () => { throw new Error('down'); } });
    const data = await service.listTranscripts({ groupBy: 'visit' });
    assert.equal(data.items.length, 3);
    assert.equal(data.items[0].patientName, null);
  });
});
