const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

// Runs the real doubt controller against in-memory doubles: no database, no AI or transcription calls.
function fixture({ ai = { ok: true, text: 'AI answer' }, transcript = null, accessible = true } = {}) {
  const store = {};
  const calls = { ai: [], transcribe: 0 };
  const query = value => {
    const q = { populate: () => q, then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
    return q;
  };
  const makeDoc = data => {
    const doc = { _id: 'd1', studentUnread: false, teacherUnread: false, ...data, saves: 0 };
    doc.messages = (data.messages || []).map((m, i) => ({ _id: `m${i + 1}`, ...m }));
    doc.save = async () => { doc.saves++; store[doc._id] = doc; };
    doc.populate = async () => doc;
    doc.toObject = () => JSON.parse(JSON.stringify(doc));
    return doc;
  };
  function Doubt(data) { return makeDoc(data); }
  Doubt.findById = id => query(store[id] || null);
  Doubt.findOne = filter => {
    const doc = store[filter._id];
    return query(doc && (!filter.status || filter.status.$in.includes(doc.status)) ? doc : null);
  };
  Doubt.updateOne = async () => ({});

  const setAi = next => { ai = next; };
  const mocks = {
    mongoose: { isValidObjectId: value => typeof value === 'string' && value.length > 0 },
    Doubt: { Doubt },
    lessonAccess: {
      getAccessibleSection: async () => accessible
        ? { lesson: { title: 'Femur', courseId: 'c1', topicId: 't1' }, topic: { title: 'Lower limb' },
            section: { title: 'Intro', type: 'video' }, courseTitle: 'MBBS', lessonText: '' }
        : null,
    },
    'aiTutor.service': { generateTutorReply: async (_context, turns) => { calls.ai.push(turns); return ai; } },
    'transcription.service': { transcribeAudio: async () => { calls.transcribe++; return transcript; } },
    'upload.middleware': { VOICE_UPLOAD_DIR: path.join(__dirname, 'no-such-dir') },
  };
  const mockRequire = name => {
    if (name === 'fs' || name === 'path') return require(name);
    const key = name.split('/').at(-1);
    if (!(key in mocks)) throw new Error(`Unmocked import: ${name}`);
    return mocks[key];
  };
  const source = ts.transpileModule(fs.readFileSync(require.resolve('../server/src/controllers/doubt.controller.ts'), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', source)(mockRequire, module, module.exports);

  const call = async (handler, { user = { _id: 's1', role: 'student' }, id = 'd1', body = {}, file, params = {}, query: q = {} } = {}) => {
    const res = { code: 200, status(code) { this.code = code; return this; }, json(payload) { this.payload = payload; return this; } };
    await module.exports[handler]({ user, params: { id, ...params }, body, query: q, file }, res);
    return res;
  };
  const seed = data => { const doc = makeDoc({ studentId: 's1', lessonId: 'l1', sectionId: 'sec1', status: 'ai', ...data }); store[doc._id] = doc; return doc; };
  return { call, seed, store, calls, setAi };
}

const voiceFile = { path: path.join(__dirname, 'no-such-dir', 'voice.webm'), filename: 'voice-1.webm', mimetype: 'audio/webm;codecs=opus', size: 10 };
const newQuestion = extra => ({ body: { lessonId: 'l1', sectionId: 'sec1', ...extra } });

test('a typed question is saved, answered by the AI, with the video position passed along', async () => {
  const f = fixture();
  const res = await f.call('createDoubt', newQuestion({ text: 'Where does the femur articulate?', videoTime: '65' }));
  assert.equal(res.code, 201);
  assert.equal(res.payload.data.status, 'ai');
  assert.deepEqual(res.payload.data.messages.map(m => m.author), ['student', 'ai']);
  assert.equal(res.payload.data.messages[0].videoTime, 65);
  assert.match(f.calls.ai[0].at(-1).text, /1m 5s into the video/);
});

test('questions need text or audio, a size limit, and a section the student can access', async () => {
  assert.equal((await fixture().call('createDoubt', newQuestion({ text: '   ' }))).code, 400);
  assert.equal((await fixture().call('createDoubt', newQuestion({ text: 'x'.repeat(2001) }))).code, 400);
  const locked = fixture({ accessible: false });
  assert.equal((await locked.call('createDoubt', newQuestion({ text: 'Hi' }))).code, 404);
  assert.equal(locked.calls.ai.length, 0);
});

test('another student cannot read, post to, escalate or play audio from a thread', async () => {
  const f = fixture();
  const doc = f.seed({ messages: [{ author: 'student', text: 'Mine', audio: { filename: 'voice-1.webm', mimeType: 'audio/webm' } }] });
  const other = { _id: 's2', role: 'student' };
  for (const [handler, extra] of [['addDoubtMessage', { body: { text: 'Hi' } }], ['escalateDoubt', {}], ['retryDoubtAnswer', {}],
    ['markDoubtRead', {}], ['streamDoubtAudio', { params: { messageId: 'm1' } }]]) {
    assert.equal((await f.call(handler, { user: other, ...extra })).code, 404, handler);
  }
  assert.equal(doc.messages.length, 1);
  assert.equal(doc.status, 'ai');
  assert.equal(f.calls.ai.length, 0);
});

test('follow-ups keep the conversation for the AI, and the AI stops once a teacher is asked', async () => {
  const f = fixture();
  const doc = f.seed({ messages: [{ author: 'student', text: 'Q1' }, { author: 'ai', text: 'A1' }] });
  await f.call('addDoubtMessage', { body: { text: 'Q2' } });
  assert.deepEqual(f.calls.ai[0].map(t => [t.role, t.text]), [['user', 'Q1'], ['assistant', 'A1'], ['user', 'Q2']]);

  const escalated = await f.call('escalateDoubt');
  assert.equal(escalated.payload.data.status, 'awaiting-teacher');
  assert.equal(doc.teacherUnread, true);
  await f.call('addDoubtMessage', { body: { text: 'More detail for the teacher' } });
  assert.equal(f.calls.ai.length, 1);
  assert.equal(doc.messages.at(-1).author, 'student');
});

test('an AI failure keeps the question, flags it, and can be retried', async () => {
  const f = fixture({ ai: { ok: false, reason: 'api-error' } });
  const res = await f.call('createDoubt', newQuestion({ text: 'Q' }));
  assert.equal(res.code, 201);
  assert.equal(res.payload.data.messages.length, 1);
  assert.equal(res.payload.data.messages[0].aiFailed, true);
  assert.equal(res.payload.data.status, 'ai');

  f.setAi({ ok: true, text: 'Recovered' });
  const retried = await f.call('retryDoubtAnswer', { id: res.payload.data._id });
  assert.deepEqual(retried.payload.data.messages.map(m => m.author), ['student', 'ai']);
  assert.equal(retried.payload.data.messages[0].aiFailed, undefined);
  assert.equal((await f.call('retryDoubtAnswer', { id: res.payload.data._id })).code, 400);
});

test('a transcribed voice note is answered by the AI and never exposes its stored filename', async () => {
  const f = fixture({ transcript: 'What is the linea aspera?' });
  const res = await f.call('createDoubt', { ...newQuestion({ durationSec: '12' }), file: voiceFile });
  const [question, answer] = res.payload.data.messages;
  assert.equal(question.transcript, 'What is the linea aspera?');
  assert.deepEqual(question.audio, { mimeType: 'audio/webm', fileSize: 10, durationSec: 12 });
  assert.equal(answer.author, 'ai');
  assert.equal(f.calls.ai[0].at(-1).text.includes('linea aspera'), true);
  assert.equal(JSON.stringify(res.payload).includes('voice-1.webm'), false);
});

test('a voice note that cannot be transcribed goes straight to the teacher', async () => {
  const f = fixture({ transcript: null });
  const res = await f.call('createDoubt', { ...newQuestion(), file: voiceFile });
  assert.equal(res.code, 201);
  assert.equal(res.payload.data.status, 'awaiting-teacher');
  assert.equal(res.payload.data.teacherUnread, true);
  assert.equal(f.calls.ai.length, 0);
});

test('teachers only see escalated threads; a reply marks it answered and a follow-up reopens it', async () => {
  const f = fixture();
  const doc = f.seed({ messages: [{ author: 'student', text: 'Q' }, { author: 'ai', text: 'A' }] });
  const admin = { _id: 'a1', role: 'admin' };
  assert.equal((await f.call('getAdminDoubt', { user: admin })).code, 404);
  assert.equal((await f.call('replyToDoubt', { user: admin, body: { text: 'Answer' } })).code, 404);

  await f.call('escalateDoubt');
  assert.equal((await f.call('replyToDoubt', { user: admin, body: { text: '  ' } })).code, 400);
  const replied = await f.call('replyToDoubt', { user: admin, body: { text: 'Teacher answer' } });
  assert.equal(replied.payload.data.status, 'answered');
  assert.equal(replied.payload.data.messages.at(-1).author, 'teacher');
  assert.equal(doc.studentUnread, true);
  assert.equal(doc.teacherUnread, false);

  await f.call('markDoubtRead');
  assert.equal(doc.studentUnread, false);
  await f.call('addDoubtMessage', { body: { text: 'Thanks, one more thing' } });
  assert.equal(doc.status, 'awaiting-teacher');
  assert.equal(doc.teacherUnread, true);
  assert.equal(f.calls.ai.length, 0);
});
