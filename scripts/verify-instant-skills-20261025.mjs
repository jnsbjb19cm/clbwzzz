import assert from 'node:assert/strict';
import { TALENT_NODES } from '../src/core/TalentRegistry.js';
import { getSkillResolutionDelay, getSkillVisualDuration } from '../src/battle/SkillAnimationConfig.js';
import { getSkillEffect } from '../src/core/SkillRegistry.js';

for (const node of TALENT_NODES.filter(n => n.skillId && n.desc?.includes('瞬间'))) {
  assert.equal(getSkillResolutionDelay(node.skillId), 0, `${node.name} must be instant`);
}
assert.equal(getSkillResolutionDelay(503), 0, '暴风雪 must be instant');
assert.ok(getSkillResolutionDelay(559) > 0, '神圣复苏 is NOT instant');
assert.equal(getSkillEffect(559).amount, 130, '神圣复苏 must heal 130');
assert.ok(getSkillVisualDuration(503) > 0, 'instant skills retain visuals');
console.log('PASS talent instant semantics and sacred revival');
