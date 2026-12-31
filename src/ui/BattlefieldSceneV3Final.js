import {
  CELL_W,
  FIELD_H,
  FIELD_W,
  LANES,
  canUnitHitBase,
  cellCenterX,
  cellCenterY,
  colFracToX,
  getAttackCooldown,
  getProjectileHitFrac,
  laneFracToY,
  roundBattleAmount,
} from '../battle/BattleConfig.js';
import { BattleEngine } from '../battle/BattleEngine.js';
import { measureBattleFloatViewport } from '../battle/BattleFloatText.js';
import { BattleRenderer } from '../battle/BattleRenderer.js';
import { resolveProjectileHit } from '../battle/Projectile.js';
import { isEffectivelyFlying, unitAnimPlayer } from '../battle/UnitAnimPlayer.js';
import { CARD_FACE_OVERLAY, resNum } from '../battle/unitDisplayTuning.js';
import { SpriteAtlas } from '../core/SpriteAtlas.js';
import { audio } from '../core/AudioManager.js';
import { skillAnimPlayer } from '../battle/SkillAnimPlayer.js';
import skillPosData from '../data/skillPosition.json' with { type: 'json' };
import { BattleView } from './BattleView.js';

const PATCH_FLAG = Symbol.for('clbwzzz.battlefieldSceneV3Final');
const NORMAL_SCALE = 1.78;
const LARGE_SCALE = 1.46;
const SMALL_SCALE = 2.22;
const SMALL_FLYING_SCALE = 2.10;
const TOP_LANE_COMPENSATION = 1 / 0.82;
const CACTUS_BULLET_RES = new Set([4, 25]);
const BATTLE_BODY_DROP_Y = 4;
// Soft-mud ninja needs an extra nudge into its base; keep this per-card.
const BODY_EXTRA_DROP_BY_RES = Object.freeze({28: 6, 6: 6, 70: 4});
const RENDER_SCALE_BY_RES = Object.freeze({35: 0.87});

const OVERSIZED_NAMES = new Set([
  '黑铁土豆',
  '黑铁土豆卫兵',
  '黑铁土豆守卫',
  '飞行忍者',
]);

const UNDERSIZED_NAMES = new Set([
  '寒冰椰子',
  '仙人掌',
  '极·寒冰椰子',
  '嗜血稻草人',
  '稻草人',
  '三头仙人掌',
  '巨盾核桃卫兵',
  '怪物面包机',
  '太古巫婆',
  '部落野人',
  '太古野人',
  '火龙',
  '丛林守护者',
  '圣光十字军',
  '战争古树',
  '西瓜太郎',
  '真西瓜大郎',
  '真西瓜太郎',
  '死神',
  '软泥怪',
  '软泥忍者怪',
  '软泥忍者怪（分身）',
  '蒲公英医生',
]);

const SKILL_POSITION = new Map();
for (const row of skillPosData ?? []) {
  if (row?.position != null) SKILL_POSITION.set(Number(row.cardId), Number(row.position));
}

function normalizeName(value) {
  return String(value ?? '')
    .replaceAll('·', '')
    .replaceAll(' ', '')
    .trim();
}

const sizeGroupsByName = new Map();
function unitScaleGroup(unit) {
  const raw = unit?.name ?? '';
  let group = sizeGroupsByName.get(raw);
  if (group) return group;
  const name = normalizeName(raw);
  group = 'normal';
  if (OVERSIZED_NAMES.has(name) || name.startsWith('黑铁土豆')) group = 'large';
  else if (UNDERSIZED_NAMES.has(name)) group = 'small';
  if (sizeGroupsByName.size >= 512) sizeGroupsByName.clear();
  sizeGroupsByName.set(raw, group);
  return group;
}

function displayCompensation(renderer) {
  const cached = Number(renderer?.battleDisplayCompensation);
  return Number.isFinite(cached) && cached > 0 ? cached : 1;
}

function withUndistortedScale(renderer, x, y, scale, draw) {
  const ctx = renderer.ctx;
  const compensateX = displayCompensation(renderer);
  ctx.save();
  const scaleX = compensateX * scale;
  ctx.transform(scaleX, 0, 0, scale, x * (1 - scaleX), y * (1 - scale));
  try {
    return draw();
  } finally {
    ctx.restore();
  }
}

function scaleForUnit(unit, layout) {
  const group = unitScaleGroup(unit);
  let scale = group === 'large'
    ? LARGE_SCALE
    : group === 'small'
      ? (layout?.flying || isEffectivelyFlying(unit) ? SMALL_FLYING_SCALE : SMALL_SCALE)
      : NORMAL_SCALE;

  /* BattleRenderer 的旧布局会把第一行固定乘 0.82；这里精确抵消，确保同卡跨行同尺寸。 */
  if (Number(unit?.lane) === 0) scale *= TOP_LANE_COMPENSATION;
  scale *= RENDER_SCALE_BY_RES[resNum(unit)] ?? 1;
  return scale;
}

function drawUnitSpriteV3(renderer, ctx, engine, unit, layout, { advanceClock = true } = {}) {
  if (!layout) return false;
  const scale = scaleForUnit(unit, layout);
  renderer._v3VisualAudit ??= [];
  if (renderer._v3VisualAudit.length > 240) renderer._v3VisualAudit.length = 0;
  renderer._v3VisualAudit.push({
    uid: unit.uid,
    name: unit.name,
    lane: unit.lane,
    group: unitScaleGroup(unit),
    scale,
  });

  return withUndistortedScale(renderer, layout.cx, layout.footY, scale, () => unitAnimPlayer.draw(
    ctx,
    unit,
    engine,
    layout.portraitX,
    layout.portraitY,
    layout.portraitW,
    layout.portraitH,
    {
      flipX: layout.flipX,
      footY: (layout.flying ? layout.footY : layout.laneFootY)
        + BATTLE_BODY_DROP_Y
        + (BODY_EXTRA_DROP_BY_RES[resNum(unit)] ?? 0),
      advanceClock,
    },
  ));
}

// 先按所在行排深度。同一行内地形和陷阱垫底，移动单位在前，交错行走时不按阵营抢层。
function bodyLayer(unit) {
  if (unit.neutral || unit.pvpNeutral || unit.team === 'neutral' || unit.isLowTarget?.()) return 0;
  return unit.isMovable?.() ? 2 : 1;
}

function compareUnitDepth(a, b) {
  return a.lane - b.lane
    || bodyLayer(a) - bodyLayer(b)
    || (a.alive ? 1 : 0) - (b.alive ? 1 : 0)
    || a.uid - b.uid;
}

function drawUnitsV3(ctx, engine, deferLabels = false) {
  this._v3VisualAudit ??= [];
  this._v3VisualAudit.length = 0;
  const batch = this._unitDrawBatch ??= {alive: [], ground: [], aerial: [], layouts: new Map()};
  const {alive, ground, aerial, layouts} = batch;
  alive.length = ground.length = aerial.length = 0;
  layouts.clear();
  for (const unit of engine.units) {
    if (!unit.alive && !(unit._deathUntil && engine.time < unit._deathUntil)) continue;
    alive.push(unit);
    const layout = this.computeUnitLayout(engine, unit);
    if (!layout) continue;
    layouts.set(unit, layout);
    // viewType 6 must stay on the aerial render layer even while landing/low HP;
    // otherwise a foreground terrain block can incorrectly cover it.
    if (isEffectivelyFlying(unit) || Number(unit.viewType) === 6) aerial.push(unit);
    else ground.push(unit);
  }
  this._visibleUnitCount = alive.length;
  ground.sort(compareUnitDepth);
  aerial.sort(compareUnitDepth);

  // 按同样的深度画底座，避免快照中的单位顺序改变时底座互相闪压。
  const drawBase = (unit) => this.drawUnitHalo(ctx, unit, layouts.get(unit), engine);
  for (const unit of ground) drawBase(unit);
  for (const unit of aerial) drawBase(unit);
  const drawUnit = (unit) => {
    const layout = layouts.get(unit);
    this.drawUnitSprite(ctx, engine, unit, layout);
    if (CARD_FACE_OVERLAY[resNum(unit)]) this.drawUnitCardFace(ctx, unit, layout, engine);
    unit._prevRenderX = unit.col;
  };
  for (const unit of ground) drawUnit(unit);
  this.drawProjectiles(ctx, engine);
  for (const unit of aerial) drawUnit(unit);

  // 整帧绘制时在技能、命中特效之后统一绘制信息，浮字依然最后显示。
  const drawLabels = () => {
    for (const unit of ground) this.drawUnitUi(ctx, unit, layouts.get(unit), engine);
    for (const unit of aerial) this.drawUnitUi(ctx, unit, layouts.get(unit), engine);
  };
  if (deferLabels) return drawLabels;
  drawLabels();
}

function drawProjectilesV3(ctx, engine) {
  for (const projectile of engine.projectiles ?? []) {
    if (!projectile.launched) continue;
    const drawX = colFracToX(projectile.x);
    const visualLane = Number.isFinite(Number(projectile.visualLane))
      ? Number(projectile.visualLane)
      : Number.isFinite(Number(projectile.y))
        ? Number(projectile.y)
        : Number(projectile.hitLane ?? projectile.lane) || 0;
    const drawY = laneFracToY(visualLane, projectile.arcOffset ?? 0);
    const visualScale = projectile.trajectory === 'parabola' ? 1.24 : 1.14;

    withUndistortedScale(this, drawX, drawY, visualScale, () => {
      if (projectile.sourceRes != null) {
        const pack = this.bulletAnims.get(String(projectile.sourceRes));
        if (pack?.meta?.animations?.yidong) {
          const size = projectile.trajectory === 'parabola' ? 30 : 24;
          this.drawBulletAnimFrame(
            ctx,
            pack,
            'yidong',
            drawX,
            drawY,
            size,
            projectile.flightT ?? 0,
            projectile.owner === 'enemy',
          );
          return;
        }
        void this.requestBulletAnim(projectile.sourceRes);
      }

      const image = (projectile.sourceRes != null
        ? this.bulletCache.get(projectile.sourceRes)
        : null) ?? this.bulletCache.get('default');
      const size = projectile.trajectory === 'parabola' ? 28 : 22;
      if (image) {
        ctx.save();
        const bulletRes = projectile.sourceRes != null ? Number(projectile.sourceRes) : null;
        const angle = bulletRes != null
          && CACTUS_BULLET_RES.has(bulletRes)
          && projectile.trajectory === 'straight'
          ? (projectile.owner === 'player' ? 0 : Math.PI)
          : Math.atan2(
              (Number(projectile.hitLane) - Number(projectile.lane)) * 0.35,
              Number(projectile.hitCol) - Number(projectile.startCol),
            );
        ctx.translate(drawX, drawY);
        ctx.rotate(angle);
        SpriteAtlas.draw(ctx, image, -size / 2, -size / 2, size, size);
        ctx.restore();
        return;
      }

      ctx.beginPath();
      ctx.arc(drawX, drawY, 8, 0, Math.PI * 2);
      ctx.fillStyle = projectile.color;
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
    });
  }
}

function updateProjectilesV3(dt) {
  for (const projectile of this.projectiles) {
    if (projectile.done) continue;
    const previousX = projectile.x;
    projectile.update(dt);
    if (projectile.launched) projectile.flightT = (projectile.flightT ?? 0) + dt;

    if (
      projectile.launched
      && projectile.trajectory === 'straight'
      && !projectile.visualOnly
      && !projectile.pierce
      && !projectile.targetBase
    ) {
      const collisionLane = Number.isFinite(Number(projectile.hitLane))
        ? Number(projectile.hitLane)
        : Number(projectile.lane) || 0;
      const collision = this.firstProjectileContactInLane(projectile, previousX, collisionLane);

      if (collision) {
        projectile.x = collision.front;
        projectile.resolveCol = collision.front;
        projectile.collidedUnit = collision.unit;
        projectile.done = true;
      }
    }

    if (projectile.done) resolveProjectileHit(projectile, this);
  }
  this.projectiles = this.projectiles.filter((projectile) => !projectile.done);
}

function tripleRows(lane) {
  const start = Math.max(0, Math.min(LANES - 3, Number(lane) - 1));
  return [start, start + 1, start + 2];
}

function tryTripleAttackV3(unit) {
  unit.atkTimer = getAttackCooldown(unit.atkSpeed);
  const damage = roundBattleAmount(
    Math.max(1, (unit.atk + this.getAuraBonus(unit) + (unit.tempAtkBonus ?? 0)) * 0.5),
  );
  let bullets = 0;

  for (const lane of tripleRows(unit.lane)) {
    const best = this.pickPriorityTarget(unit, this.getEnemiesInLane(unit, lane));
    let target = best;
    if (!target && canUnitHitBase(unit) && !unit.isMovable?.()) {
      target = {
        _isBase: true,
        lane,
        col: unit.getBaseFracCol(),
        team: unit.team === 'player' ? 'enemy' : 'player',
      };
    }
    if (!target) continue;

    const hitCol = target._isBase
      ? target.col
      : getProjectileHitFrac(unit.team, target.col);
    this.fireProjectile(unit, target, damage, {
      trajectory: 'straight',
      targetUid: target._isBase ? null : target.uid,
      targetBase: target._isBase ? (unit.team === 'player' ? 'enemy' : 'player') : null,
      hitLane: lane,
      hitCol,
      resolveCol: hitCol,
    });
    const projectile = this.projectiles.at(-1);
    if (projectile) projectile.visualLane = lane;
    bullets += 1;
  }

  if (bullets > 0) {
    audio.playAttack(unit.cardId, unit);
    this.pushLog(`${unit.name} 三路攻击：${tripleRows(unit.lane).map((lane) => lane + 1).join('、')}路`);
    return true;
  }
  return false;
}

function resolveSkillTarget(effect) {
  const target = effect?.target ?? effect?.targetCell ?? {};
  const lane = Number(effect?.targetLane ?? effect?.lane ?? target?.lane ?? target?.row ?? 2);
  const col = Number(effect?.targetCol ?? effect?.col ?? target?.col ?? target?.column ?? 5.5);
  return {
    lane: Number.isFinite(lane) ? lane : 2,
    col: Number.isFinite(col) ? col : 5.5,
  };
}

function drawSkillFxV3(ctx, engine) {
  for (const effect of engine.skillFx ?? engine.skillEffects ?? []) {
    const target = resolveSkillTarget(effect);
    const positionType = SKILL_POSITION.get(Number(effect.skillId));
    const remain = 1 - effect.t / Math.max(0.001, effect.duration || 1);
    const alpha = effect.t < 0.05 ? effect.t / 0.05 : Math.min(1, remain * 4);
    const fullScreen = effect.fullScreen || positionType === 2;

    if (fullScreen) {
      // Canvas may be larger than the nominal FIELD to cover viewport padding at
      // small display scales. Cover that whole visible canvas, not just 0..FIELD,
      // otherwise full-screen skills get clipped at the edges.
      const scale = Number(this?.fieldScale) || 1;
      const canvasWidth = Math.max(FIELD_W, Number(this?.canvas?.width) || FIELD_W);
      const canvasHeight = Math.max(FIELD_H, Number(this?.canvas?.height) || FIELD_H);
      const viewLeft = -Number(this?.fieldOffsetX || 0) / scale;
      const viewTop = -Number(this?.fieldOffsetY || 0) / scale;
      skillAnimPlayer.drawCover(
        ctx,
        effect.skillId,
        viewLeft,
        viewTop,
        canvasWidth / scale,
        canvasHeight / scale,
        effect.t,
        alpha * 0.92,
        effect.loop === true,
      );
      continue;
    }

    let cx = cellCenterX(target.col);
    const cy = cellCenterY(target.lane);
    if (positionType === 5) {
      if (effect.targetBase === 'player' || effect.side === 'player') cx = 4;
      else if (effect.targetBase === 'enemy' || effect.side === 'enemy') cx = FIELD_W - 4;
    } else if (positionType === 6 && Number.isFinite(Number(effect.fixedX))) {
      cx = Number(effect.fixedX);
    }

    const size = CELL_W * Math.max(1.35, 1.35 + (Number(effect.radius) || 0) * 1.35);
    if (positionType === 4) {
      skillAnimPlayer.draw(ctx, effect.skillId, cx - CELL_W * 0.85, cy, size * 0.9, effect.t, alpha, effect.loop === true);
      skillAnimPlayer.draw(ctx, effect.skillId, cx + CELL_W * 0.85, cy, size * 0.9, effect.t, alpha, effect.loop === true);
    } else {
      skillAnimPlayer.draw(ctx, effect.skillId, cx, cy, size, effect.t, alpha, effect.loop === true);
    }
  }
}

function configureViewportCanvas(view, root) {
  const viewport = root?.querySelector?.('.battle-game-wrap');
  const field = root?.querySelector?.('.battlefield-wrap');
  const canvas = root?.querySelector?.('#battle-canvas');
  const renderer = view?.renderer;
  if (!(viewport instanceof HTMLElement)
    || !(field instanceof HTMLElement)
    || !(canvas instanceof HTMLCanvasElement)
    || !renderer) return;

  const viewportRect = viewport.getBoundingClientRect();
  const fieldRect = field.getBoundingClientRect();
  if (!viewportRect.width || !viewportRect.height || !fieldRect.width || !fieldRect.height) return;

  const scaleX = fieldRect.width / FIELD_W;
  const scaleY = fieldRect.height / FIELD_H;
  const displayLeft = Math.max(0, fieldRect.left - viewportRect.left);
  const displayRight = Math.max(0, viewportRect.right - fieldRect.right);
  const displayTop = Math.max(0, fieldRect.top - viewportRect.top);
  const displayBottom = Math.max(0, viewportRect.bottom - fieldRect.bottom);
  const logicalLeft = displayLeft / Math.max(scaleX, 0.0001);
  const logicalRight = displayRight / Math.max(scaleX, 0.0001);
  const logicalTop = displayTop / Math.max(scaleY, 0.0001);
  const logicalBottom = displayBottom / Math.max(scaleY, 0.0001);
  const canvasWidth = Math.max(1, Math.round(FIELD_W + logicalLeft + logicalRight));
  const canvasHeight = Math.max(1, Math.round(FIELD_H + logicalTop + logicalBottom));

  if (canvas.width !== canvasWidth) canvas.width = canvasWidth;
  if (canvas.height !== canvasHeight) canvas.height = canvasHeight;
  renderer.fieldScale = 1;
  renderer.fieldOffsetX = logicalLeft;
  renderer.fieldOffsetY = logicalTop;

  canvas.classList.add('battle-canvas-viewport-v3');
  canvas.style.setProperty('left', `${-displayLeft}px`, 'important');
  canvas.style.setProperty('top', `${-displayTop}px`, 'important');
  canvas.style.setProperty('right', 'auto', 'important');
  canvas.style.setProperty('bottom', 'auto', 'important');
  canvas.style.setProperty('width', `${viewportRect.width}px`, 'important');
  canvas.style.setProperty('height', `${viewportRect.height}px`, 'important');
  canvas.dataset.viewportPadding = [displayLeft, displayTop, displayRight, displayBottom]
    .map((value) => value.toFixed(1))
    .join(',');
  field.dataset.viewportCanvas = 'true';
  measureBattleFloatViewport(canvas);
}

function alignBaseBars(root) {
  const viewport = root?.querySelector?.('.battle-game-wrap');
  const topUi = root?.querySelector?.('.top-ui');
  const player = root?.querySelector?.('.base-hp-slot.player');
  const enemy = root?.querySelector?.('.base-hp-slot.enemy');
  if (!(viewport instanceof HTMLElement) || !(topUi instanceof HTMLElement)) return;
  const viewportRect = viewport.getBoundingClientRect();
  const stage = topUi.parentElement;
  if (!viewportRect.width || !viewportRect.height || !stage?.offsetWidth || !stage.offsetHeight) return;
  // 单机舞台可能已缩放、居中，联机舞台通常直接铺屏。只抵消手牌栏继承的变换。
  const stageRect = stage.getBoundingClientRect();
  const sx = stageRect.width / stage.offsetWidth;
  const sy = stageRect.height / stage.offsetHeight;
  if (!sx || !sy || !topUi.offsetWidth || !topUi.offsetHeight) return;
  const scale = Math.min(viewportRect.width * .64 / topUi.offsetWidth,
    viewportRect.height / 7 / topUi.offsetHeight);
  const dx = (viewportRect.left + viewportRect.width / 2 - stageRect.left - stageRect.width / 2) / sx;
  const dy = (viewportRect.top - stageRect.top) / sy;
  topUi.style.setProperty('--hand-fit', `translate(${dx}px, ${dy}px) scale(${scale / sx}, ${scale / sy})`);
  const topRect = topUi.getBoundingClientRect();
  const leftWidth = Math.max(0, topRect.left - viewportRect.left);
  const rightWidth = Math.max(0, viewportRect.right - topRect.right);

  if (player instanceof HTMLElement) {
    if (player.parentElement !== viewport) viewport.append(player);
    player.style.setProperty('left', '0px', 'important');
    player.style.setProperty('right', 'auto', 'important');
    player.style.setProperty('top', '0px', 'important');
    player.style.setProperty('width', `${leftWidth.toFixed(1)}px`, 'important');
  }
  if (enemy instanceof HTMLElement) {
    if (enemy.parentElement !== viewport) viewport.append(enemy);
    enemy.style.setProperty('right', '0px', 'important');
    enemy.style.setProperty('left', 'auto', 'important');
    enemy.style.setProperty('top', '0px', 'important');
    enemy.style.setProperty('width', `${rightWidth.toFixed(1)}px`, 'important');
  }
}

export function installBattlefieldSceneV3Final() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;

  BattleEngine.prototype.tryTripleAttack = tryTripleAttackV3;
  BattleRenderer.prototype.unitVisualScale = function unitVisualScale(unit, layout) {
    const scale = scaleForUnit(unit, layout);
    return { x: scale * displayCompensation(this), y: scale };
  };
  BattleEngine.prototype.updateProjectiles = updateProjectilesV3;
  BattleRenderer.prototype.drawUnitSprite = function drawUnitSpriteSceneV3(
    ctx,
    engine,
    unit,
    layout,
    options,
  ) {
    return drawUnitSpriteV3(this, ctx, engine, unit, layout, options);
  };
  BattleRenderer.prototype.drawUnits = drawUnitsV3;
  BattleRenderer.prototype.drawProjectiles = drawProjectilesV3;
  BattleRenderer.prototype.drawSkillFx = drawSkillFxV3;

  const previousRenderBattle = BattleView.prototype.renderBattle;
  BattleView.prototype.renderBattle = async function renderBattleSceneV3(root) {
    const result = await previousRenderBattle.call(this, root);
    root.querySelector('.game-container')?.classList.add('battle-scene-v3-final');
    configureViewportCanvas(this, root);
    alignBaseBars(root);
    this._baseBarResize?.disconnect();
    const top = root.querySelector('.top-ui');
    const canvas = root.querySelector('#battle-canvas');
    if (top && typeof ResizeObserver === 'function') {
      this._baseBarResize = new ResizeObserver(() => {
        alignBaseBars(root);
        measureBattleFloatViewport(canvas);
      });
      this._baseBarResize.observe(top);
      this._baseBarResize.observe(top.closest('.battle-game-wrap'));
      if (canvas) this._baseBarResize.observe(canvas);
    }
    requestAnimationFrame(() => {
      configureViewportCanvas(this, root);
      alignBaseBars(root);
    });
    return result;
  };

  const previousDestroy = BattleView.prototype.destroy;
  BattleView.prototype.destroy = function destroySceneLayout(...args) {
    this._baseBarResize?.disconnect();
    this._baseBarResize = null;
    return previousDestroy.apply(this, args);
  };

  const previousFit = BattleView.prototype.fitBattleScale;
  BattleView.prototype.fitBattleScale = function fitBattleSceneV3(root) {
    const result = previousFit.call(this, root);
    configureViewportCanvas(this, root);
    alignBaseBars(root);
    return result;
  };



  window.__verifyBattlefieldSceneV3 = () => {
    const canvas = document.querySelector('#battle-canvas.battle-canvas-viewport-v3');
    const renderer = document.querySelector('.battle-scene-v3-final')?.__battleView?.renderer;
    return {
      enabled: Boolean(canvas),
      canvasRect: canvas?.getBoundingClientRect?.() ?? null,
      intrinsic: canvas ? `${canvas.width}x${canvas.height}` : null,
      viewportPadding: canvas?.dataset.viewportPadding ?? null,
      tripleRows: Array.from({ length: LANES }, (_, lane) => tripleRows(lane)),
      unitScales: { normal: NORMAL_SCALE, oversized: LARGE_SCALE, undersized: SMALL_SCALE },
      visualAudit: renderer?._v3VisualAudit ?? [],
    };
  };

  // Keep the original size-calibration contract available to browser regressions
  // while the V3 renderer remains the sole owner of the actual scale rules.
  window.__verifyBattlefieldUnitSizeFinal = () => {
    const sourceLaneFactors = [0.82, 1, 1, 1, 1];
    const groupNames = {
      normal: 'normal',
      large: 'oversized',
      small: 'undersized',
    };
    const targetFactors = {
      normal: NORMAL_SCALE,
      oversized: LARGE_SCALE,
      undersized: SMALL_SCALE,
    };
    const names = [
      '花生射手',
      '未列出的普通卡',
      '黑铁土豆雷',
      '飞行忍者',
      '三头仙人掌',
      '火龙',
    ];
    const samples = names.map((name) => {
      const internalGroup = unitScaleGroup({ name });
      const group = groupNames[internalGroup] ?? 'normal';
      const targetFactor = targetFactors[group];
      return {
        name,
        group,
        targetFactor,
        scaleByLane: sourceLaneFactors.map((sourceFactor, lane) => ({
          lane,
          sourceFactor,
          drawScale: scaleForUnit({ name, lane }, { flying: false }),
          effectiveFactor: sourceFactor * scaleForUnit({ name, lane }, { flying: false }),
        })),
      };
    });
    return {
      enabled: true,
      sourceLaneFactors,
      targetFactors,
      samples,
    };
  };
}
