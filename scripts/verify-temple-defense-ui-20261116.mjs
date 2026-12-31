/**
 * 2026-11-16 海底神殿 BOSS 关卡 UI / 素材回归（自带 vite，不依赖外部服务器）。
 *  ① 野外冒险·海底神殿 Boss 选择页：场景背景 + 5 只 Boss 按参考图分布 + “抵御 13 波”说明；
 *  ② 新素材可访问（只用于冒险页）；
 *  ③ 战斗内地图保持原样（backtemple.png，不做替换）；
 *  ④ 战斗内“抵御波次”HUD：进度/剩余敌人/清完提示正确，普通 Boss 自动隐藏。
 */
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 5203, strictPort: true, open: false, hmr: false } });
await server.listen();
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.route('**/api/**', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));

try {
  await page.goto('http://127.0.0.1:5203/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => globalThis.__clbwzAppInstance?.db, null, { timeout: 120000 });
  await page.waitForTimeout(500);

  const result = await page.evaluate(async () => {
    const { updateDefenseHud, decorateBossBattle } = await import('/src/ui/BossCoopBridgeFinal.js');
    const { TEMPLE_BOSSES } = await import('/src/data/TempleBosses.js');
    const { renderAdventureBosses } = await import('/src/ui/AdventureMapReset.js');
    const { updateUnitFromSnapshot } = await import('/src/ui/PvpAuthoritySyncFinal.js');
    const out = {};
    {
      const view={engine:{time:10},pvp:{team:'blue'},__pvpLatestSnapshot:{t:10}};
      const boss={col:10,lane:3,moveSpeed:1,atk:20};
      const minion={col:9,lane:3,moveSpeed:1,atk:20};
      const common={team:'enemy',cardId:81,hp:100,maxHp:100,col:10,lane:3,atk:20,alive:true,state:'default'};
      updateUnitFromSnapshot(view,boss,{...common,uid:99,boss:true,bossCommanderOnly:true,attackingBase:true},true);
      updateUnitFromSnapshot(view,minion,{...common,uid:98,boss:false},true);
      out.commanderSync={ok:boss.bossCommanderOnly && boss.isBoss && boss.moveSpeed===0 && boss.atk===0 && !boss.attackingBase && !minion.bossCommanderOnly && minion.moveSpeed===1 && minion.atk===20};
    }

    // ① Boss 选择页：5 只 Boss、新立绘、抵御 13 波说明
    {
      const root = document.createElement('div');
      root.innerHTML = '<div id="worldmap-content"></div>';
      document.body.append(root);
      const view = { state: { stageClaimed: [] }, onNavigate() {} };
      renderAdventureBosses(view, root, 'temple');
      const content = root.querySelector('#worldmap-content');
      const buttons = [...content.querySelectorAll('[data-boss]')];
      const imgs = buttons.map((button) => button.querySelector('img')?.getAttribute('src') || '');
      out.templePage = {
        bossCount: buttons.length,
        bossIds: buttons.map((button) => button.dataset.boss),
        header: content.querySelector('header p')?.textContent?.trim() || '',
        portraitSrcs: imgs,
      };
      out.templePage.ok = out.templePage.bossCount === 5
        && out.templePage.header.includes('抵御 13 波')
        && imgs.every((src, i) => buttons[i].dataset.boss === 'boss_shark'
          ? src.split('?')[0] === '/sprites/unit_anim/81.png'
          : src === TEMPLE_BOSSES.find(b => b.id === buttons[i].dataset.boss)?.referenceArt)
        && Boolean(content.querySelector('.reset-temple-map'));
      root.remove();
    }

    // ② 新素材可访问（只用于野外冒险页，且背景保持原图横版方向，不能旋转成竖版）
    {
      const urls = [
        '/adventure-reset/temple-boss-bg.webp',
        ...TEMPLE_BOSSES.map((boss) => boss.referenceArt),
      ];
      const statuses = [];
      for (const url of urls) {
        const response = await fetch(url, { cache: 'no-store' });
        statuses.push({ url, status: response.status, type: response.headers.get('content-type') || '' });
      }
      out.assets = statuses;
      out.assetsOk = statuses.every((entry) => entry.status === 200);
      const image = new Image();
      image.src = '/adventure-reset/temple-boss-bg.webp';
      await image.decode();
      out.assets.push({ url: '/adventure-reset/temple-boss-bg.webp', size: `${image.naturalWidth}x${image.naturalHeight}`, landscape: image.naturalWidth > image.naturalHeight });
      out.assetsOk = out.assetsOk && image.naturalWidth > image.naturalHeight;
    }

    // ③ 战斗内地图保持原样
    {
      const { SCENE_SETS, BOSS_SCENE } = await import('/src/battle/BattleBackground.js');
      const response = await fetch('/battle/background/backtemple.png', { cache: 'no-store' });
      out.battleMap = {
        templeBase: SCENE_SETS.temple.base,
        bossSharkScene: BOSS_SCENE.boss_shark,
        oldBackgroundStatus: response.status,
      };
      out.battleMap.ok = out.battleMap.templeBase === 'backtemple.png'
        && out.battleMap.bossSharkScene === 'beach'
        && out.battleMap.oldBackgroundStatus === 200;
    }

    // ④ 敌方 BOSS 识别：名字/模式/体型缩放都要落到正确的 BOSS 单位上
    {
      const root = document.createElement('div');
      root.innerHTML = '<div class="battle-page"><div class="immersive-stage"></div><div class="battle-game-wrap"><span id="orb-enemy-name"></span></div></div>';
      document.body.append(root);
      const bossUnit = { uid: 99, cardId: 81, res: '81', team: 'enemy', lane: 3, col: 10, isBoss: false, moveSpeed: 1 };
      const sameCardMinion = { uid: 98, cardId: 81, team: 'enemy', isBoss: false, moveSpeed: 1 };
      const view = {
        viewRoot: root,
        engine: { status: 'win', units: [sameCardMinion, bossUnit] },
        pvp: { mode: 'boss', bossId: 'boss_shark', difficulty: '普通' },
        db: {},
        renderer: {},
      };
      decorateBossBattle(view, {
        mode: 'boss',
        status: 'finished',
        winner: 'blue',
        boss: { id: 'boss_shark', name: '狂暴的刀牙', difficulty: '普通', cardId: 81, displayScale: 4 },
        defense: { total: 13, wave: 13, cleared: 13, active: false, remaining: 0 },
        units: [{ uid: 99, cardId: 81, boss: true, bossScale: 4 }],
        players: [],
      });
      out.bossIdentity = {
        enemyName: root.querySelector('#orb-enemy-name')?.textContent || '',
        mode: root.querySelector('.battle-game-wrap')?.dataset.battleMode || '',
        stage: root.querySelector('.immersive-stage')?.textContent || '',
        bossId: root.querySelector('.battle-game-wrap')?.dataset.bossId || '',
        isBoss: Boolean(bossUnit.isBoss),
        commanderOnly: bossUnit.bossCommanderOnly === true,
        minionUnchanged: !sameCardMinion.isBoss && sameCardMinion.moveSpeed === 1,
        displayScale: Number(bossUnit.__bossDisplayScale) || 0,
      };
      out.bossIdentity.ok = out.bossIdentity.enemyName === '狂暴的刀牙'
        && out.bossIdentity.mode === 'boss'
        && out.bossIdentity.bossId === 'boss_shark'
        && out.bossIdentity.isBoss === true
        && out.bossIdentity.commanderOnly
        && out.bossIdentity.minionUnchanged
        && out.bossIdentity.displayScale === 4
        && out.bossIdentity.stage.includes('抵御13波');
      root.remove();
    }

    // ⑤ 战斗内 HUD
    {
      const view = { viewRoot: document.createElement('div') };
      view.viewRoot.innerHTML = '<div class="battle-page"></div>';
      const first = updateDefenseHud(view, {
        defense: { total: 13, wave: 1, cleared: 0, active: true, remaining: 3, waveTotal: 6, pending: 3, batch: 1, batches: 3, nextIn: 4, shielded: true },
      });
      const hudText = first?.querySelector('[data-defense-text]')?.textContent || '';
      const barWidth = first?.querySelector('[data-defense-fill]')?.style.width || '';
      const second = updateDefenseHud(view, {
        defense: { total: 13, wave: 5, cleared: 2, active: true, batch: 3, batches: 3, nextIn: 10, remaining: 9, shielded: true },
      });
      const secondText = second?.querySelector('[data-defense-text]')?.textContent || '';
      const cleanup = updateDefenseHud(view, {
        defense: { total: 13, wave: 13, batch: 9, batches: 9, active: true, remaining: 5, done: true },
      });
      const cleanupText = cleanup.querySelector('[data-defense-text]').textContent;
      const complete = updateDefenseHud(view, {
        defense: { total: 13, wave: 13, cleared: 13, active: false, remaining: 0, shielded: true },
      });
      const completeText = complete?.querySelector('[data-defense-text]')?.textContent || '';
      updateDefenseHud(view, null);
      out.hud = {
        hudText,
        barWidth,
        secondText,
        completeText,
        removedForNormalBoss: !view.viewRoot.querySelector('#boss-defense-hud'),
      };
      out.hud.ok = hudText.includes('大波 1/13') && hudText.includes('小波 1/3') && hudText.includes('在场 3') && hudText.includes('下批 4 秒')
        && barWidth === '3%' && hudText.includes('待出 3')
        && secondText.includes('下一大波 10 秒') && secondText.includes('在场 9')
        && cleanupText.includes('最后清场')
        && completeText.includes('已抵御全部 13 波')
        && out.hud.removedForNormalBoss;
    }
    return out;
  });

  assert.ok(result.templePage.ok, `海底神殿 BOSS 选择页异常：${JSON.stringify(result.templePage)}`);
  assert.ok(result.commanderSync.ok, 'BOSS 非战斗标记必须通过真实同步函数；普通小怪不受影响');
  assert.ok(result.assetsOk, `新素材加载失败：${JSON.stringify(result.assets)}`);
  assert.ok(result.battleMap.ok, `战斗内地图不应被改动：${JSON.stringify(result.battleMap)}`);
  assert.ok(result.bossIdentity.ok, `敌方 BOSS 识别异常：${JSON.stringify(result.bossIdentity)}`);
  assert.ok(result.hud.ok, `抵御波次 HUD 异常：${JSON.stringify(result.hud)}`);
  assert.deepEqual(errors, [], `页面报错：${errors.join(' | ')}`);
  console.log(JSON.stringify({ passed: true, ...result }));
} finally {
  await browser.close();
  await server.close();
}
