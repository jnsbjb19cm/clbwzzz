/**
 * 2026-10-23 任务链路运行时回归（浏览器，自带 vite）：
 *  ① 玩家升级 → 任务系统 _lastPlayerLevel 同步（主线23「升至10级」在解锁后直接 10/10）；
 *  ② 世界地图点「悲伤密林」→ visit_area 事件 → 主线51 进度 +1；
 *  ③ 主线49 完成后「片刻喘息」自动完成（auto 任务链）；
 *  ④ 海底神殿挑战须完成 mq49 才能领奖，提前击败仍展示进度。
 */
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 5198, strictPort: true, open: false, hmr: false } });
await server.listen();
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.route('**/api/**', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));

try {
  await page.goto('http://127.0.0.1:5198/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => globalThis.__clbwzAppInstance?.db, null, { timeout: 120000 });
  await page.waitForTimeout(600);

  const result = await page.evaluate(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const { authStore } = await import('/src/core/AuthStore.js');
    const { setPlayerStorageUser } = await import('/src/core/PlayerStorage20261010.js');
    const { QuestView } = await import('/src/ui/QuestView.js');
    const { WorldMapView } = await import('/src/ui/WorldMapView.js');
    const { QUEST_GROUPS } = await import('/src/data/QuestCatalog.js');
    const { visibleQuests } = await import('/src/battle/QuestProgressRules.js');
    const app = globalThis.__clbwzAppInstance;
    authStore.user = { id: 'quest-chain-runtime', nickname: '链路测试' };
    setPlayerStorageUser('quest-chain-runtime');

    const readState = () => JSON.parse(localStorage.getItem('clbwz_quest_v12') || '{}');
    const writeState = (state) => {
      const base = {
        dailyDate: '', weeklyDate: '', dailyProgress: {}, dailyClaimed: [], weeklyProgress: {}, weeklyClaimed: [],
        mainProgress: {}, mainClaimed: [], sideProgress: {}, sideClaimed: [], achievementProgress: {},
        achievementClaimed: [], challengeProgress: {}, challengeClaimed: [], levelClaimed: [],
        _extra: { questBackfillV13: true },
      };
      localStorage.setItem('clbwz_quest_v12', JSON.stringify({ ...base, ...state }));
    };
    const mainIds = (count) => QUEST_GROUPS.main.filter(q => Number(q.id.slice(2)) <= count).map((quest) => quest.id);
    const out = {};

    // ① 等级同步：mq01~mq22 已领，把玩家从 1 级升到 10 级 → mq23 立即 10/10
    writeState({ mainClaimed: mainIds(22) });
    app.player.level = 1;
    app._questLevelReported = 1;
    app.updatePlayerDisplay();
    await sleep(50);
    app.player.level = 10;
    app.updatePlayerDisplay();
    await sleep(100);
    {
      const state = readState();
      const mq23 = QUEST_GROUPS.main.find(q => q.id === 'mq23');
      out.levelSync = {
        lastLevel: state._lastPlayerLevel ?? null,
        mq23: Number(state.mainProgress?.[mq23.id] || 0),
        goal: mq23.goal,
      };
      out.levelSync.ok = out.levelSync.lastLevel === 10 && out.levelSync.mq23 === mq23.goal;
    }

    // ② 悲伤密林入口 → visit_area（mq01~mq49 已领，mq50「片刻喘息」应自动完成，mq51 计数）
    writeState({ mainClaimed: mainIds(49), _extra: { questBackfillV13: true } });
    {
      const root = document.createElement('main');
      document.body.append(root);
      const view = new WorldMapView(app.player, app.db, app.cardInventory, app.inventory, {
        onNavigate() {}, onDepart() {}, onPlayerUpdate() {},
      });
      view.render(root);
      const forestButton = root.querySelector('button[data-map="forest"]');
      out.visitArea = { hasButton: Boolean(forestButton) };
      forestButton?.click();
      await sleep(120);
      const state = readState();
      out.visitArea.areaVisited = Number(state._extra?.areasVisited?.painforest || 0);
      out.visitArea.mq51 = Number(state.mainProgress?.mq51 || 0);
      out.visitArea.mq50 = Number(state.mainProgress?.mq50 || 0); // auto 任务应自动完成
      out.visitArea.ok = out.visitArea.areaVisited === 1 && out.visitArea.mq51 === 1 && out.visitArea.mq50 === 1;
      root.remove();
    }

    // ③④ 验证按前置筛选后的可解锁挑战集合
    const challengeIds = () => {
      const state = readState();
      // 面板另展示锁定任务，下面单独检查锁定提示和领奖按钮。
      const fake = { ...state, mainClaimed: [...(state.mainClaimed || [])] };
      return visibleQuests('challenge', fake, QUEST_GROUPS.challenge, QUEST_GROUPS).map((quest) => String(quest.id));
    };
    writeState({ mainClaimed: mainIds(48), _extra: { questBackfillV13: true } });
    const before = challengeIds();
    writeState({ mainClaimed: mainIds(49), _extra: { questBackfillV13: true } });
    const after = challengeIds();
    out.challengeGate = {
      templeBefore: ['cq5', 'cq6', 'cq7', 'cq8', 'cq9'].filter((id) => before.includes(id)),
      templeAfter: ['cq5', 'cq6', 'cq7', 'cq8', 'cq9'].filter((id) => after.includes(id)),
    };
    out.challengeGate.ok = out.challengeGate.templeBefore.length === 0 && out.challengeGate.templeAfter.length === 5;

    // ④ 恢复的「秘境材料」支线 UI：mq53 已领 + 背包已有 60 个巫蛊 → 以毒攻毒 50/50 可领取，详情显示提交 50
    writeState({ mainClaimed: mainIds(53), _extra: { questBackfillV13: true } });
    {
      const originalCountItem = app.inventory.countItem;
      app.inventory.countItem = (itemId) => (Number(itemId) === 53001 ? 60 : 0);
      const root = document.createElement('div');
      document.body.append(root);
      try {
        const view = new QuestView(app.db, app.cardInventory, app.player, { itemDb: app.itemDb, inventory: app.inventory });
        view.category = 'side';
        view.selected.side = 'sq28';
        view.render(root);
        const listText = root.querySelector('#quest-list')?.textContent ?? '';
        const detailText = root.querySelector('#quest-detail')?.textContent ?? '';
        out.materialQuest = {
          inList: listText.includes('以毒攻毒'),
          submitNote: detailText.includes('需要提交') && detailText.includes('多特的巫蛊') && detailText.includes('×50'),
          claimButton: Boolean(root.querySelector('.quest-detail-claim')),
          progress: detailText.includes('50 / 50'),
        };
        out.materialQuest.ok = out.materialQuest.inList && out.materialQuest.submitNote
          && out.materialQuest.claimButton && out.materialQuest.progress;
      } finally {
        app.inventory.countItem = originalCountItem;
        root.remove();
      }
    }

    // 经真实战斗面板上报击败，验证重绘、难度和前置解锁都不会丢进度。
    const { BattleView } = await import('/src/ui/BattleView.js');
    const challengeRoot = document.createElement('div');
    const battleRoot = document.createElement('div');
    battleRoot.innerHTML = '<div id="result-overlay"><span id="result-desc"></span></div>';
    const bossQuests = QUEST_GROUPS.challenge.filter(q => q.bossDefeatId);
    const finish = (bossId, difficulty, status = 'win', spectator = false) => {
      const battle = Object.assign(Object.create(BattleView.prototype), {
        db: app.db, pvp: { mode: 'boss', bossId, difficulty, spectator },
        engine: { status, stage: {}, time: 100, units: [] }, syncResultAudio() {},
      });
      battle.updateResultOverlay(battleRoot);
      battle.updateResultOverlay(battleRoot);
    };
    const challengeView = new QuestView(app.db, app.cardInventory, app.player, {itemDb: app.itemDb, inventory: app.inventory});
    challengeView.category = 'challenge';
    challengeView.selected.challenge = 'cq9';
    writeState({});
    finish('boss_princess', '普通');
    finish('boss_princess', '困难', 'lose');
    challengeView.render(challengeRoot);
    const detail = () => challengeRoot.querySelector('#quest-detail');
    const canClaim = () => Boolean(detail().querySelector('.quest-detail-claim'));
    const beforeHard = detail().textContent.includes('0 / 1');
    finish('boss_princess', '困难', 'win', true);
    const spectatorIgnored = !readState()._extra.bossDefeatsById['boss_princess:困难'];
    finish('boss_princess', '困难');
    challengeView.renderContent(challengeRoot);
    const stored = readState();
    out.hardBoss = {
      beforeHard, spectatorIgnored,
      hardWins: stored._extra.bossDefeatsById['boss_princess:困难'],
      lockedProgress: detail().textContent.includes('1 / 1'),
      showsPrerequisite: detail().textContent.includes('终极混战') && !canClaim(),
    };
    writeState({ ...stored, mainClaimed: ['mq49'] });
    challengeView.renderContent(challengeRoot);
    out.hardBoss.unlockWithoutReplay = canClaim();
    writeState({});
    finish('boss_ice', '困难');
    finish('boss_gravo', '困难');
    challengeView.renderContent(challengeRoot);
    out.hardBoss.forestLocked = !challengeView.stateFor(bossQuests.find(q => q.id === 'cq3')).ready;
    for (const q of bossQuests.filter(q => !['cq2','cq3'].includes(q.id))) finish(q.bossId, '困难');
    writeState({ ...readState(), mainClaimed: ['mq49'] });
    challengeView.renderContent(challengeRoot);
    out.hardBoss.allReady = bossQuests.filter(q => challengeView.stateFor(q).ready).length;
    out.hardBoss.total = readState()._extra.totalBossDefeats;
    challengeView._questEvents?.abort();

    writeState({ mainClaimed: mainIds(4) });
    QuestView.dispatch('card_strengthen_attempt', { count: 1 });
    const failed = readState();
    QuestView.dispatch('card_strengthen', { count: 1 });
    QuestView.dispatch('card_strengthen_attempt', { count: 1 });
    const success = readState();
    out.strength = [failed.mainProgress.mq05, failed.dailyProgress.dq7, failed.weeklyProgress.wq5,
      success.sideProgress.sq1, success.weeklyProgress.wq5, success.achievementProgress.aq18,
      success._extra.totalStrengthens, success._extra.totalStrengthenAttempts];
    writeState({ mainClaimed: mainIds(10), sideClaimed: ['sq1','sq7','sq2','sq8'],
      _extra: { questBackfillV13: true, totalStrengthenAttempts: 24, totalCrafts: 14 } });
    QuestView.dispatch('card_strengthen_attempt', { count: 1 });
    QuestView.dispatch('card_strengthen', { count: 1 });
    QuestView.dispatch('card_craft', { count: 1 });
    QuestView.dispatch('battle_pvp', { count: 2 });
    QuestView.dispatch('battle_win', { count: 3 });
    QuestView.dispatch('pvp_win', { count: 1 });
    QuestView.dispatch('item_gain', { itemId: 10002, count: 100 });
    QuestView.dispatch('item_gain', { itemId: 10001, count: 27 });
    QuestView.dispatch('item_use', { itemId: 10001, count: 10 });
    const series = readState().sideProgress;
    out.series = [series.sq36,series.sq37,series.sq44,series.sq45,series.sq52,series.sq53,series.sq64];
    writeState({ mainClaimed: mainIds(30) });
    const { GuildView } = await import('/src/ui/GuildView.js');
    writeState({mainClaimed:mainIds(3)});
    QuestView.dispatch('card_use',{cardId:1,count:3});
    const winWith=(plays,skillCasts=0)=>QuestView.dispatch('battle_win',{won:true,plays,skillCasts});
    winWith([{id:2,lane:0},{id:1,lane:0},{id:1,lane:1}]);
    const turn1=readState();
    winWith([{id:1,lane:0},{id:2,lane:0},{id:1,lane:1}]);
    const turn2=readState();
    winWith([{id:2,lane:1},{id:1,lane:1}]);
    const turn3=readState();
    out.practice=[turn1.sideProgress.sq73,turn1.sideProgress.sq74||0,turn2.sideProgress.sq74||0,
      turn3.sideProgress.sq74,turn3.sideProgress.sq75||0,turn3.dailyProgress.guild_light];
    const host=document.createElement('div');
    document.body.append(host);
    const view=new QuestView(app.db,app.cardInventory,app.player,{itemDb:app.itemDb,inventory:app.inventory});
    view.category='side';
    view.render(host);
    host.querySelector('.practice-filter').click();
    out.practice.push(host.querySelectorAll('.quest-list-item').length);
    out.portraits = host.querySelectorAll('.practice-portrait img').length;
    out.steps = [...host.querySelectorAll('.practice-portrait small')].map(el=>el.textContent);
    view._questEvents.abort();
    const {guildOrders,orderBoard,drawOrders}=await import('/src/data/GuildOrders.js');
    const draw=drawOrders(()=>0.34);
    const orders=new GuildView({player:app.player});
    orders.root=host;
    host.innerHTML='<div class="reference-guild-title"><h2></h2></div><div id="guild-main"></div><div class="reference-guild-footer"><nav></nav></div>';
    orders.api={get:async()=>({members:[]}),put:async()=>{},post:async()=>orderBoard(draw,turn3,turn3.dailyDate,new Set())};
    orders.renderGuild({guildId:1,role:'member',level:1});
    host.querySelector('[data-guild-orders]').click();
    await sleep(30);
    out.orderButtons=host.querySelectorAll('[data-order]').length;
    orders.destroy();
    host.remove();
    writeState({ mainClaimed: mainIds(30) });
    const guild = new GuildView();
    guild.root = document.createElement('div');
    guild.root.innerHTML = '<div id="guild-main"></div>';
    document.body.append(guild.root);
    guild.api = { get: async () => ({ guilds: [{ guildId: 1, name: '试验公会' }] }),
      post: async () => ({ ok: true }) };
    await guild.renderNoGuild();
    const join = guild.root.querySelector('[data-join-guild]');
    join.click();
    await Promise.resolve();
    out.guild = [readState().mainProgress.mq31, readState().challengeProgress.cq18 || 0, join.textContent];
    guild.root.remove();
    // 清理测试账号的任务存档，避免污染真实账号
    try { localStorage.removeItem('clbwz_quest_v12'); } catch { /* ignore */ }
    return out;
  });

  assert.deepEqual(result.strength, [1,1,1,2,2,2,1,2]);
  assert.deepEqual(result.series, [25,25,15,15,1,1,27]);
  assert.deepEqual(result.practice,[1,0,0,1,0,1,7]);
  assert.equal(result.portraits,7);
  assert(result.steps.includes('4/5'));
  assert.equal(result.orderButtons,7);
  assert.deepEqual(result.guild, [1,0,'等待审批']);
  assert.deepEqual(result.hardBoss, {
    beforeHard: true, spectatorIgnored: true, hardWins: 1, lockedProgress: true,
    showsPrerequisite: true, unlockWithoutReplay: true, forestLocked: true, allReady: 9, total: 9,
  });
  assert.ok(result.levelSync.ok, `等级同步失败：${JSON.stringify(result.levelSync)}`);
  assert.ok(result.visitArea.ok, `visit_area / auto 任务失败：${JSON.stringify(result.visitArea)}`);
  assert.ok(result.challengeGate.ok, `海底神殿前置失败：${JSON.stringify(result.challengeGate)}`);
  assert.ok(result.materialQuest.ok, `秘境材料支线 UI 失败：${JSON.stringify(result.materialQuest)}`);
  assert.deepEqual(errors, [], `页面报错：${errors.join(' | ')}`);
  console.log(JSON.stringify({ passed: true, ...result }));
} finally {
  await browser.close();
  await server.close();
}
