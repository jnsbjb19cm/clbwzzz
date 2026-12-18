// 记录实际携带的实例，不把训练场试用卡或同名的其他副本算进去。
export function battleDeckIdentity(engine) {
  return (engine?.deck || []).filter(e => e?.bagIndex >= 0 && e.instance).map(e => ({
    slotIndex: Number(e.bagIndex), cardId: Number(e.card.id),
    craftQuality: Number(e.instance.craftQuality ?? 2), star: Number(e.instance.star ?? e.instance.strengthLv ?? 0),
  }));
}
