import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile, stat, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = 'test-results/compiled-suite';
const stages = [
  ['rendering', 'arena-model-loading'],
  ['collection', 'collection-sort'],
  ['collection', 'collection-trophy-progress'],
  ['shell', 'ranked-track'],
  ['progression', 'home-trophy-rewards'],
  ['progression', 'home-trophy-claim'],
  ['profile', 'profile-favorites-route'],
  ['collection', 'collection-definitions'],
  ['progression', 'opaque-rewards'],
  ['mapmaker', 'mapmaker-modifiers'],
].map(([group, name]) => ({
  runner: `${name}.browser.mjs`,
  path: `tests/browser/${group}/${name}.browser.mjs`,
  proof: `test-results/${name}/verification.json`,
}));
const pageBundleStages = new Set(stages.slice(0, 4).map(({ runner }) => runner));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
async function entry() {
  const response = await fetch(base); assert.equal(response.status, 200);
  const html = await response.text();
  const path = /src="(\/assets\/index-[\w-]+\.js)"/.exec(html)?.[1];
  assert.ok(path, 'Expected Vite compiled entry; this command does not target the DEV server');
  const script = await fetch(new URL(path, base)); assert.equal(script.status, 200);
  const hash = sha(Buffer.from(await script.arrayBuffer()));
  const distHtml = await readFile('dist/index.html', 'utf8');
  const distPath = /src="(\/assets\/index-[\w-]+\.js)"/.exec(distHtml)?.[1];
  assert.equal(path, distPath, 'Server is not serving the current local dist entry');
  assert.equal(hash, sha(await readFile(`dist${path}`)), 'Served entry differs from current local dist bytes');
  return {path, sha256:hash};
}
await mkdir(output,{recursive:true});
const report={status:'running',url:base,scope:'Compiled arena loading, collection sorting and trophy progress, Ranked null-model routes, home trophy previews and claim, Profile Favorite loading/sorting, shared collection definitions, covered WebGL rendering and Map Maker modifier selection/save/reopen; not complete app or Android fidelity',stages:[]};
const runnerEnv = { ...process.env, BRAWL_URL: base };
delete runnerEnv.BRAWL_OUTPUT;
try {
  report.bundle=await entry();
  const resumed = [];
  if (process.env.BRAWL_RESUME_COMPILED === '1') {
    const previous = JSON.parse(await readFile(`${output}/verification.json`, 'utf8'));
    assert.deepEqual(previous.bundle, report.bundle, 'Cannot resume a different compiled bundle');
    for (const prior of previous.stages) {
      const expected = stages[resumed.length];
      assert.ok(expected, 'Resume stages must form an ordered prefix');
      assert.equal(prior.runner, expected.runner, 'Resume stages must form an ordered prefix');
      assert.equal(prior.exitCode, 0);
      assert.deepEqual(prior.bundleBefore, report.bundle);
      assert.deepEqual(prior.bundleAfter, report.bundle);
      assert.equal(sha(await readFile(expected.path)), prior.runnerSha256, 'Completed runner changed');
      const proof = await readFile(prior.proofArchive);
      assert.equal(sha(proof), prior.sha256, 'Completed proof changed');
      assert.equal(JSON.parse(proof).status, 'passed');
      resumed.push(prior);
    }
    report.resumedFrom = previous.archive;
  }
  const archive = `${output}/runs/${Date.now()}-${report.bundle.sha256.slice(0,12)}`;
  await mkdir(archive,{recursive:true});
  report.archive=`${archive}/verification.json`;
  report.stages.push(...resumed);
  await writeFile(`${output}/verification.json`,JSON.stringify(report,null,2));
  for (const { runner, path, proof } of stages.slice(resumed.length)) {
    const bundleBefore = await entry();
    assert.deepEqual(bundleBefore, report.bundle, 'Compiled entry changed before runner');
    const runnerSha256 = sha(await readFile(path));
    await unlink(proof).catch(error => { if (error.code !== 'ENOENT') throw error; });
    const started=Date.now();
    const result=spawnSync(process.execPath,[path],{env:runnerEnv,encoding:'utf8',windowsHide:true,timeout:300000,maxBuffer:8*1024*1024});
    await writeFile(`${output}/${runner}.log`,(result.stdout??'')+(result.stderr??''));
    assert.equal(result.status,0,`${runner}: ${result.error?.message??result.stderr??'runner failed'}`);
    assert.ok((await stat(proof)).mtimeMs>=started-1000,`${runner}: stale proof`);
    const bytes=await readFile(proof), data=JSON.parse(bytes);
    assert.equal(data.status,'passed',`${runner}: incomplete proof`);
    if (pageBundleStages.has(runner)) {
      assert.ok(Array.isArray(data.bundleChecks) && data.bundleChecks.length > 0, `${runner}: missing per-page bundle proof`);
      for (const check of data.bundleChecks) {
        assert.equal(check.sha256, report.bundle.sha256, `${runner}: page loaded a different bundle`);
        assert.equal(check.matchesDist, true, `${runner}: page bundle differs from dist`);
      }
    }
    const bundleAfter = await entry();
    assert.deepEqual(bundleAfter, report.bundle, 'Compiled entry changed during runner');
    assert.equal(sha(await readFile(path)), runnerSha256, `${runner}: runner changed during execution`);
    const proofArchive=`${archive}/${runner}.verification.json`;
    await writeFile(proofArchive,bytes,{flag:'wx'});
    report.stages.push({runner,proof,proofArchive,sha256:sha(bytes),exitCode:result.status,runnerSha256,bundleBefore,bundleAfter});
    await writeFile(`${output}/verification.json`,JSON.stringify(report,null,2));
  }
  report.status='passed';
} catch(error) {report.status='failed';report.failure=String(error.stack??error);process.exitCode=1;}
finally {
  const bytes=JSON.stringify(report,null,2);
  if(report.archive) await writeFile(report.archive,bytes,{flag:'wx'});
  await writeFile(`${output}/verification.json`,bytes);
  console.log(JSON.stringify(report));
}
