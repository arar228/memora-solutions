import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TUNNEL_PROFILES, initialTunnelTier, tunnelRenderBudget, createTunnelGovernor, prefersVectorTunnel } from '../src/pages/AttentionLab/tunnelPerformance.js';
import { createTunnelShell } from '../src/pages/AttentionLab/tunnelShell.js';
import { createTunnelGeometries } from '../src/pages/AttentionLab/sculptureGeometry.js';
import { tunnelMood } from '../src/pages/AttentionLab/latticeMath.js';

test('phones, weak PCs and data-saving start low; missing hints start conservatively', () => {
  assert.equal(initialTunnelTier(), 'balanced');
  for (const hints of [{width:390}, {coarse:true,width:1200}, {mobile:true,width:900}, {memory:4,width:1920}, {cores:2}, {saveData:true}]) assert.equal(initialTunnelTier(hints), 'low');
  assert.equal(initialTunnelTier({width:1920,memory:8,cores:12}), 'high');
  assert.equal(initialTunnelTier({width:1920,cores:8}), 'balanced');
});

test('skip the 3D download for data saver, reduced motion and missing WebGL2 only', () => {
  for (const hints of [{ saveData: true }, { reduced: true }, { webgl2: false }]) {
    assert.equal(prefersVectorTunnel(hints), true);
  }
  assert.equal(prefersVectorTunnel({ webgl2: true, mobile: true, width: 320 }), false);
  assert.equal(prefersVectorTunnel({}), false);
});

test('tiers honor native DPR, driver samples and explicit pixel budgets', () => {
  for (const tier of Object.keys(TUNNEL_PROFILES)) {
    for (const [width,height] of [[390,844],[844,390],[1920,1080],[3840,2160]]) for (const dpr of [.75,1,2,3]) {
      const result = tunnelRenderBudget(width,height,dpr,tier,8);
      assert.ok(result.ratio <= dpr);
      assert.ok(width * height * result.ratio ** 2 <= TUNNEL_PROFILES[tier].pixelBudget + .001);
      assert.ok(result.samples <= TUNNEL_PROFILES[tier].samples);
    }
  }
  assert.equal(tunnelRenderBudget(390,844,3,'low',8).samples,0);
  assert.equal(TUNNEL_PROFILES.low.post,false);
  for (const invalid of [NaN,Infinity,undefined,-1]) {
    const result = tunnelRenderBudget(invalid,invalid,invalid,'unknown',invalid);
    assert.ok(result.ratio > 0 && Number.isFinite(result.ratio));
    assert.equal(result.samples,0);
  }
});

test('governor requires sustained slow frames and only steps down', () => {
  const governor = createTunnelGovernor('high');
  const sample = (count, ms) => Array.from({length:count},()=>governor.sample(ms)).filter(Boolean);
  assert.deepEqual(sample(59,40),[]);
  assert.deepEqual(sample(1,40),['balanced']);
  assert.deepEqual(sample(60,50),['low']);
  assert.deepEqual(sample(60,35),[], '30fps is healthy in low mode');
  assert.deepEqual(sample(60,100),['fallback']);
  assert.deepEqual(sample(60,16),[], 'there is no quality oscillation');
});

test('idle/hidden resets and a transient spike do not trigger a downgrade', () => {
  const governor = createTunnelGovernor('balanced');
  for(let i=0;i<59;i++) assert.equal(governor.sample(45),null);
  governor.reset();
  assert.equal(governor.sample(45),null);
  governor.sample(240);
  for(let i=0;i<120;i++) assert.equal(governor.sample(16),null);
  for(const invalid of [NaN,Infinity,undefined,-1,0]) assert.equal(governor.sample(invalid),null);
  const verySlow = createTunnelGovernor('low');
  for(let i=0;i<59;i++) assert.equal(verySlow.sample(800),null);
  assert.equal(verySlow.sample(800),'fallback');
});

test('low geometry preserves chapters with fewer surface and focal triangles', () => {
  const high=createTunnelShell(undefined,48), low=createTunnelShell(undefined,12);
  const highObjects=createTunnelGeometries(), lowObjects=createTunnelGeometries(true);
  try {
    assert.deepEqual(low.cells,high.cells);
    assert.ok(low.geometry.attributes.position.count < high.geometry.attributes.position.count * .55);
    assert.ok(lowObjects[1].attributes.position.count < highObjects[1].attributes.position.count * .4);
    assert.ok(lowObjects[3].attributes.position.count < highObjects[3].attributes.position.count * .2);
    for(const progress of [0,.5,1]) {
      low.update(tunnelMood(progress));
      assert.ok([...low.geometry.attributes.position.array].every(Number.isFinite));
      assert.ok([...low.geometry.attributes.normal.array].every(Number.isFinite));
    }
  } finally {high.geometry.dispose();low.geometry.dispose(); [...highObjects,...lowObjects].forEach(item=>item.dispose());}
});

test('low path avoids HDR composers/LTC downloads and disposes on timeout/context failure', () => {
  const renderer=readFileSync(new URL('../src/pages/AttentionLab/sculptureRenderer.js',import.meta.url),'utf8');
  const component=readFileSync(new URL('../src/pages/AttentionLab/AttentionSculpture.jsx',import.meta.url),'utf8');
  assert.match(renderer,/if \(tier !== 'low'\) \{\s*const \{ RectAreaLightUniformsLib \}/);
  assert.match(renderer,/if \(TUNNEL_PROFILES\[tier\].post\) \{/);
  assert.match(renderer,/if \(hdr\) \{\s*const room/);
  assert.match(renderer,/antialias: false/);
  assert.match(renderer,/Math.abs\(lastTwist - mood.twist\).*Math.abs\(lastSpiral - mood.spiral\)/);
  assert.match(renderer,/event.pointerType === 'touch'/);
  assert.match(component,/deadline = setTimeout\(showFallback, 15000\)/);
  assert.match(component,/engine\?\.destroy\(\); engine = null/);
  assert.match(component,/controller.abort\(\)/);
  assert.match(component,/catch\(showFallback\)/);
});
