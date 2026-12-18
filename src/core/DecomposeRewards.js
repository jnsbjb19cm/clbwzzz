import rules from '../data/craftRules.json' with { type: 'json' };

export const DECOMPOSE_DNA_CHANCE = rules.decomposeDnaChance;

// 仅对 1～4 级卡调用。旧碎片表只提供道具 ID，合成所需数量不参与拆解。
export function decomposePreview(quality, piece) {
  const base = rules.decomposeBase[quality] ?? rules.decomposeBase[1];
  return {
    gem: base.gem,
    gemExtraChance: base.gemExtraChance ?? 0,
    parchmentChance: base.parchmentChance,
    pieceItemId: piece?.item_id ?? null,
    pieceChance: piece?.item_id ? DECOMPOSE_DNA_CHANCE : 0,
    pieceCount: 0,
  };
}

// 只在确认拆解后逐张抽取。预览、重绘和重复选中均不掷骰。
export function rollDecomposeRewards(preview, rng = Math.random) {
  return {
    gem: preview.gem + Number(rng() < preview.gemExtraChance),
    parchmentCount: Number(rng() < preview.parchmentChance),
    pieceCount: preview.pieceItemId && rng() < preview.pieceChance ? 1 : 0,
  };
}

