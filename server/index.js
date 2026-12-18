import { expireMail } from './domain/mailDelivery.js';
import { serveClientBundles } from './clientBundles.js';
import { AUTHORITY_TRANSPORT_OPTIONS } from './socket/AuthorityTransportOptions.js';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { Server } from 'socket.io';
import '../src/battle/BattleEngineBaseEdgeCompat.js';
import { installBattleMeleeContactFinal } from '../src/battle/BattleMeleeContactFinal.js';
import { installBattleMushroomProjectileFinal } from '../src/battle/BattleMushroomProjectileFinal.js';
import { installBattleRuleConvergence20260830 } from '../src/battle/BattleRuleConvergence20260830.js';
import { installBattleUserRules20260903 } from '../src/battle/BattleUserRules20260903.js';
import { installBattleRuntimePerformance20260905 } from '../src/battle/BattleRuntimePerformance20260905.js';
import { config } from './config.js';
import './database.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import { authRouter } from './routes/auth.js';
import { playerRouter } from './routes/player.js';
import { playerSnapshotAuthorityRouter20260908 } from './routes/playerSnapshotAuthority20260908.js';
import { stageResultAuthorityRouter20260908 } from './routes/stageResultAuthority20260908.js';
import { itemOpenAuthorityRouter20261009 } from './routes/itemOpenAuthority20261009.js';
import { batchInventoryUseAuthorityRouter20260908 } from './routes/batchInventoryUseAuthority20260908.js';
import { playerEconomyAuthorityRouter20260908 } from './routes/playerEconomyAuthority20260908.js';
import { functionalItemAuthorityRouter20260908 } from './routes/functionalItemAuthority20260908.js';
import { playerStateDocumentRouter20260908 } from './routes/playerStateDocument20260908.js';
import { activityCenterAuthorityRouter20261215 } from './routes/activityCenterAuthority20261215.js';
import { cardBagExpandAuthorityRouter20261216 } from './routes/cardBagExpandAuthority20261216.js';
import { questRewardAuthorityRouter20260908 } from './routes/questRewardAuthority20260908.js';
import { luckyWheelAuthorityRouter20261006 } from './routes/luckyWheelAuthority20261006.js';
import { quizAuthorityRouter20261014 } from './routes/quizAuthority20261014.js';
import { installProcessGuards } from './processGuards.js';
import { databaseStatus } from './database.js';
import { questPinPersistenceRouter20260908 } from './routes/questPinPersistence20260908.js';
import { materialRefillRouter } from './routes/materialRefill.js';
import { smithyAuthorityRouter20260907 } from './routes/smithyAuthority20260907.js';
import { burrowAuthorityRouter20261010 } from './routes/burrowAuthority20261010.js';
import { socialSearchFixRouter } from './routes/socialSearchFix20260905.js';
import { storageAuthorityRouter20261009 } from './routes/storageAuthority20261009.js';
import { socialFriendFixRouter } from './routes/socialFriendFix20260905.js';
import { socialRouter } from './routes/social.js';
import { guildUpgradeAuthorityRouter20260907 } from './routes/guildUpgradeAuthority20260907.js';
import { mailRouter } from './routes/mail.js';
import { guildRouter } from './routes/guild.js';
import { guildWarehouseGridRouter } from './routes/guildWarehouseGrid.js';
import { auctionRouter, returnExpiredListings } from './routes/auction.js';
import { getPvpCardDb } from './battle/PvpCardDb.js';
import { installPvpGameplayFinal } from './battle/PvpGameplayInstall.js';
import { installPvpCombatPolishFinal } from './battle/PvpCombatPolishFinal.js';
import { installPvpSpecialSymmetryFinal } from './battle/PvpSpecialSymmetryFinal.js';
import { installPvpBaseDamageSymmetryFinal } from './battle/PvpBaseDamageSymmetryFinal.js';
import { installPvpRound2Gameplay } from './battle/PvpRound2Gameplay.js';
import { installPvpNeutralDamageOwnership20260903 } from './battle/PvpNeutralDamageOwnership20260903.js';
import { installCoopBossOwnerResourceFinal } from './battle/CoopBossOwnerResourceFinal.js';
import { installAuthorityRuleConvergence20260830 } from './battle/AuthorityRuleConvergence20260830.js';
import { installPvpBotAi20260905 } from './battle/PvpBotAi20260905.js';
import { installAuthorityPerformance20260905 } from './battle/AuthorityPerformance20260905.js';
import { installRoomBossRound2Fix } from './rooms/RoomBossRound2Fix.js';
import { installBossEncounterScriptsFinal } from './battle/BossEncounterScriptsFinal.js';
import { installRoomDeckSelection20260907 } from './rooms/RoomDeckSelection20260907.js';
import { startRoomLifetimeService } from './rooms/RoomLifetimeService.js';
import { startRandomMatchBotService } from './rooms/RandomMatchBotService.js';
import { registerSocketHandlers } from './socket/registerSocketHandlers.js';
import { installBattleChatService } from './socket/BattleChatService.js';
import { installRoomInviteService20260906 } from './socket/RoomInviteService20260906.js';
import { installSystemAnnouncementService } from './socket/SystemAnnouncementService.js';
import { installAuthoritySnapshotBackpressure20260905 } from './socket/AuthoritySnapshotBackpressure20260905.js';
import {
  registerPvpAuthorityHandlers,
  stopAllPvpAuthorityBattles,
  stopAuthorityBattleByRoom,
} from './socket/registerPvpAuthorityHandlers.js';

installPvpGameplayFinal();
installPvpCombatPolishFinal();
installPvpSpecialSymmetryFinal();
installPvpBaseDamageSymmetryFinal();
installPvpRound2Gameplay();
installBattleMeleeContactFinal();
installBattleMushroomProjectileFinal();
installCoopBossOwnerResourceFinal();
installRoomBossRound2Fix();
installBossEncounterScriptsFinal();
installRoomDeckSelection20260907();
installBattleRuleConvergence20260830();
installAuthorityRuleConvergence20260830();
installBattleUserRules20260903();
installPvpNeutralDamageOwnership20260903();
installPvpBotAi20260905();
installBattleRuntimePerformance20260905();
installAuthorityPerformance20260905();

// 2026-10-07：进程级兜底 —— 任何漏网异常都不该让整站变成 502（详见 processGuards.js）
installProcessGuards();

const app = express();
app.disable('x-powered-by');
if (config.trustProxy) app.set('trust proxy', config.trustProxy);
if (config.corsAllowAll) {
  app.use(cors({ origin: true, credentials: true }));
} else {
  app.use(cors({
    origin(origin, callback) {
      if (!origin || config.corsOrigins.includes(origin)) return callback(null, true);
      return callback(new Error('该来源不允许跨域访问'));
    },
    credentials: true,
  }));
}
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (_req, res) => {
  // 2026-10-07：把数据库状态一起报出来。
  // 全站 502 时先 curl 这个接口：能通 → 服务活着（看 db 字段就知道是不是库的问题）；
  // 连不上 → 进程根本没起来，去翻进程日志。
  res.json({ ok: true, service: 'clbwzzz-server', time: new Date().toISOString(), db: databaseStatus() });
});
app.use('/api/auth', authRouter);
app.use('/api/player', playerSnapshotAuthorityRouter20260908);
app.use('/api/player', stageResultAuthorityRouter20260908);
// 2026-10-09：新道具（礼包/蛋/情报/体验卡/数值礼盒）的权威使用，必须最先注册；
// 不认识的道具它 next() 给后面的路由，原有行为不变。
app.use('/api/player', itemOpenAuthorityRouter20261009);
// 批量使用必须先拦截 count>1，在单个道具旧路由前完成数据库原子扣除与奖励结算。
app.use('/api/player', batchInventoryUseAuthorityRouter20260908);
app.use('/api/player', playerEconomyAuthorityRouter20260908);
app.use('/api/player', functionalItemAuthorityRouter20260908);
app.use('/api/player', playerStateDocumentRouter20260908);
app.use('/api/player', activityCenterAuthorityRouter20261215);
app.use('/api/player', cardBagExpandAuthorityRouter20261216);
app.use('/api/player', questRewardAuthorityRouter20260908);
app.use('/api/player', luckyWheelAuthorityRouter20261006);
app.use('/api/player', quizAuthorityRouter20261014);   // 2026-10-14 做题充值（判分 + 周上限 600）
app.use('/api/player', questPinPersistenceRouter20260908);
// 2026-10-09：储藏室（容量 2000，背包 ↔ 储藏室互转）。
app.use('/api/player', storageAuthorityRouter20261009);
app.use('/api/player/smithy', smithyAuthorityRouter20260907);
// 2026-10-10：钻地单位（地道工兵/钻地大蒜）回基地判定 —— 服务端权威 + AES-256-GCM 加密指令
app.use('/api/player', burrowAuthorityRouter20261010);
app.use('/api/player', playerRouter);
app.use('/api/player', materialRefillRouter);
app.use('/api/mail', mailRouter);
app.use('/api/social', socialFriendFixRouter);
app.use('/api/social', socialSearchFixRouter);
app.use('/api/social', socialRouter);
app.use('/api/guild', guildUpgradeAuthorityRouter20260907);
app.use('/api/guild', guildWarehouseGridRouter);
app.use('/api/guild', guildRouter);
app.use('/api/auction', auctionRouter);
setInterval(() => returnExpiredListings().catch(error => console.error('[auction] 退回超时寄售失败', error)), 60_000).unref();

/**
 * 2026-10-09：仓库根目录 resources/ 不在 Vite 的 publicDir（那是 assets/），
 * 所以 vite build 不会把它复制进 dist，生产模式（Express 只服务 dist/）里
 * /resources/... 会 404 —— 大厅音乐 resources/newsound/homehall.wav 就在里面。
 * 这里单独挂一份，开发（5173）与生产都能按同一个路径访问。必须挂在下面的
 * catch-all（把未知路径回 index.html）之前，否则会被 index.html 顶掉。
 */
const resourcesDir = path.resolve(__dirname, '../resources');
if (fs.existsSync(resourcesDir)) {
  app.use('/resources', express.static(resourcesDir, { maxAge: '7d' }));
}

const distDir = path.resolve(__dirname, '../dist');
const indexHtml = path.join(distDir, 'index.html');
const bundleDir = path.join(distDir, 'assets');
if (fs.existsSync(bundleDir)) app.use('/assets', serveClientBundles(bundleDir));
app.use(express.static(distDir, {
  maxAge: '1d',
  setHeaders(res, filePath) {
    if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  },
}));

// SPA fallback: 只处理前端路由；API 和缺失的静态资源不返回 index.html。
app.get(/.*/, (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (req.path.startsWith('/api')) return next();
  if (path.extname(req.path)) return res.status(404).end();
  if (!fs.existsSync(indexHtml)) {
    return res.status(503).type('text/plain').send('前端未构建，请先执行 npm run build:deploy');
  }
  return res.sendFile(indexHtml, (err) => {
    if (err) next(err);
  });
});

if (fs.existsSync(indexHtml)) {
  console.log(`[clbwzzz] serving client from ${distDir}`);
} else {
  console.warn('[clbwzzz] dist/index.html 不存在：远程访问请先执行 npm run build:deploy');
}

app.use('/api', (_req, res) => res.status(404).json({ message: '接口不存在' }));
app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ message: '服务器内部错误' });
});

const server = http.createServer(app);
const socketCorsOrigin = config.corsAllowAll ? true : (origin, callback) => {
  if (!origin || config.corsOrigins.includes(origin)) return callback(null, true);
  return callback(new Error('该来源不允许跨域访问'));
};
const io = new Server(server, {
  ...AUTHORITY_TRANSPORT_OPTIONS,
  cors: { origin: socketCorsOrigin, credentials: true },
  transports: ['websocket', 'polling'],
});
installAuthoritySnapshotBackpressure20260905(io);
registerSocketHandlers(io);
registerPvpAuthorityHandlers(io, { cardDb: getPvpCardDb() });
installBattleChatService(io);
installRoomInviteService20260906(io);
installSystemAnnouncementService(io);

const stopRandomMatchBotService = startRandomMatchBotService(io);
const stopRoomLifetimeService = startRoomLifetimeService(io, { stopBattle: stopAuthorityBattleByRoom });

/** 2026-09-11 跨机：列出本机所有局域网 IPv4，方便把地址发给同网络的朋友。 */
function lanIPv4List() {
  const out = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry?.family === 'IPv4' && !entry.internal) out.push(entry.address);
    }
  }
  return out;
}

// 显式绑定 0.0.0.0，确保同局域网/跨机可访问（不只是本机）。
// 离线玩家也会收到退件。进入邮箱时另做即时检查。
setInterval(() => expireMail().catch(error => console.error('[mail] 退件失败', error)), 60000).unref();
server.listen(config.port, '0.0.0.0', () => {
  const distReady = fs.existsSync(indexHtml);
  console.log(`[clbwzzz] server listening on http://localhost:${config.port}`);
  const ips = lanIPv4List();
  if (ips.length) {
    console.log('[clbwzzz] 跨机访问（同一局域网，把这个地址发给别人）：');
    for (const ip of ips) {
      console.log(`           ${distReady ? `客户端+服务端: http://${ip}:${config.port}/` : `服务端 API/WS: http://${ip}:${config.port}`}`);
    }
    if (!distReady) console.log('           （客户端尚未构建：先执行 npm run build 即可单地址访问）');
    if (!config.corsAllowAll) console.log(`           （CORS 仅允许: ${config.corsOrigins.join(', ')}；如需放开请设 CORS_ALLOW_ALL=true）`);
  } else {
    console.log('[clbwzzz] 未检测到局域网 IPv4（可能只有本机可访问）');
  }
});

function shutdown(signal) {
  console.log(`[clbwzzz] ${signal} received, shutting down...`);
  stopRandomMatchBotService?.();
  stopRoomLifetimeService?.();
  stopAllPvpAuthorityBattles();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
