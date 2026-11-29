import { Router } from 'express';
import { db, withTransaction } from '../database.js';
import { requireAuth } from '../middleware/auth.js';
import { isOnline } from '../online.js';

export const guildRouter = Router();
guildRouter.use(requireAuth);

const GUILD_BONUS = [0.03, 0.05, 0.07, 0.10, 0.15]; // 等级1~5 合成/强化卡牌概率加成
const ROLES = new Set(['president', 'vice_president', 'elite', 'member']);
const ROLE_LABEL = {
  president: '会长',
  vice_president: '副会长',
  elite: '长老',
  member: '会员',
};

function normalizeGuildRole20260906(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function canApproveGuildJoinRole20260906(role) {
  const normalized = normalizeGuildRole20260906(role);
  return normalized === 'president' || normalized === 'vice_president';
}

function clampInt(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
}

async function getUserMember(userId) {
  return db.get(`
    SELECT gm.guild_id AS guildId, gm.role, g.name AS guildName,
           g.level, g.notice, g.created_by AS createdBy
    FROM guild_members gm
    JOIN guilds g ON g.id=gm.guild_id
    WHERE gm.user_id=?
  `, [Number(userId)]);
}

guildRouter.get('/list', async (req, res) => {
  const rows = await db.all(`
    SELECT g.id AS guildId, g.name, g.level, g.notice,
           COUNT(gm.user_id) AS memberCount
    FROM guilds g
    LEFT JOIN guild_members gm ON gm.guild_id=g.id
    GROUP BY g.id
    ORDER BY g.id
  `);
  return res.json({ ok: true, guilds: rows });
});

guildRouter.get('/my', async (req, res) => {
  const my = await getUserMember(req.user.id);
  if (!my) return res.json({ ok: true, guild: null });
  const role = normalizeGuildRole20260906(my.role);
  return res.json({
    ok: true,
    guild: {
      ...my,
      role,
      canApprove: canApproveGuildJoinRole20260906(role),
      craftStrengthBonus: GUILD_BONUS[Math.min(Math.max(my.level, 1), 5) - 1] ?? 0,
    },
  });
});

guildRouter.post('/:guildId/notice', async (req, res) => {
  const guildId = Number(req.params.guildId);
  const raw = req.body?.notice;
  if (!Number.isSafeInteger(guildId) || guildId < 1 || typeof raw !== 'string' || raw.length > 300) {
    return res.status(400).json({ message: '公告最多可填写300字' });
  }
  const notice = raw.trim();
  const my = await getUserMember(req.user.id);
  if (!my || Number(my.guildId) !== guildId || normalizeGuildRole20260906(my.role) !== 'president') {
    return res.status(403).json({ message: '只有本公会会长可以编辑公告' });
  }
  await db.run(`UPDATE guilds SET notice=? WHERE id=? AND EXISTS
    (SELECT 1 FROM guild_members WHERE guild_id=? AND user_id=? AND role='president')`,
    [notice, guildId, guildId, req.user.id]);
  const saved = await getUserMember(req.user.id);
  if (!saved || Number(saved.guildId) !== guildId || saved.notice !== notice) {
    return res.status(409).json({ message: '公告未保存，请刷新公会重试' });
  }
  return res.json({ ok:true, notice:saved.notice });
});

guildRouter.post('/create', async (req, res) => {
  const name = String(req.body.name || '').trim();
  if (name.length < 2 || name.length > 16) {
    return res.status(400).json({ message: '公会名长度必须为2到16个字符' });
  }
  const existing = await getUserMember(req.user.id);
  if (existing) return res.status(409).json({ message: '你已经加入了公会' });

  const sameName = await db.get('SELECT id FROM guilds WHERE name=?', [name]);
  if (sameName) return res.status(409).json({ message: '公会名已存在' });

  const guildId = await withTransaction(async (conn) => {
    const result = await conn.run(
      'INSERT INTO guilds(name,notice,level,created_by) VALUES(?,?,1,?)',
      [name, '', req.user.id],
    );
    const id = result.lastInsertRowid ?? result.insertId;
    await conn.run(
      'INSERT INTO guild_members(guild_id,user_id,role) VALUES(?,?,\'president\')',
      [id, req.user.id],
    );
    return id;
  });

  return res.json({ ok: true, guildId, message: '公会创建成功，你是会长' });
});

guildRouter.post('/join', async (req, res) => {
  const guildId = clampInt(req.body.guildId, 1, 2_000_000_000);
  const my = await getUserMember(req.user.id);
  if (my) return res.status(409).json({ message: '你已经加入了公会' });
  const guild = await db.get('SELECT id FROM guilds WHERE id=?', [guildId]);
  if (!guild) return res.status(404).json({ message: '公会不存在' });
  const existing = await db.get('SELECT id FROM guild_join_requests WHERE guild_id=? AND user_id=? AND status=\'pending\'', [guildId, req.user.id]);
  if (existing) return res.status(409).json({ message: '申请已发送，等待会长审批' });
  await db.run('INSERT INTO guild_join_requests(guild_id,user_id,status) VALUES(?,?,\'pending\')', [guildId, req.user.id]);
  return res.json({ ok: true, message: '入会申请已发送，等待会长审批' });
});

guildRouter.get('/:guildId/requests', async (req, res) => {
  const guildId = Number(req.params.guildId);
  const my = await getUserMember(req.user.id);
  if (!my || my.guildId !== guildId || !canApproveGuildJoinRole20260906(my.role)) {
    return res.status(403).json({ message: '只有会长/副会长可以审批申请' });
  }
  const rows = await db.all(`
    SELECT gjr.id AS requestId, gjr.user_id AS userId, p.nickname, p.level, p.honor,
           gjr.created_at AS createdAt
    FROM guild_join_requests gjr
    JOIN player_profiles p ON p.user_id=gjr.user_id
    WHERE gjr.guild_id=? AND gjr.status='pending'
    ORDER BY gjr.created_at
  `, [guildId]);
  return res.json({ ok: true, requests: rows });
});

guildRouter.post('/:guildId/approve', async (req, res) => {
  const guildId = Number(req.params.guildId);
  const my = await getUserMember(req.user.id);
  if (!my || my.guildId !== guildId || !canApproveGuildJoinRole20260906(my.role)) {
    return res.status(403).json({ message: '只有会长/副会长可以审批申请' });
  }
  const userId = clampInt(req.body.userId, 1, 2_000_000_000);
  const approve = Boolean(req.body.approve);
  const request = await db.get(
    'SELECT * FROM guild_join_requests WHERE guild_id=? AND user_id=? AND status=\'pending\'',
    [guildId, userId],
  );
  if (!request) return res.status(404).json({ message: '申请不存在或已处理' });

  await withTransaction(async (conn) => {
    await conn.run('UPDATE guild_join_requests SET status=? WHERE id=?', [approve ? 'approved' : 'rejected', request.id]);
    if (approve) {
      await conn.run('DELETE FROM guild_members WHERE guild_id=? AND user_id=?', [guildId, userId]);
      await conn.run('INSERT INTO guild_members(guild_id,user_id,role) VALUES(?,?,\'member\')', [guildId, userId]);
    }
  });
  return res.json({ ok: true, approved: approve });
});

guildRouter.post('/leave', async (req, res) => {
  const my = await getUserMember(req.user.id);
  if (!my) return res.status(404).json({ message: '你不在公会中' });
  if (normalizeGuildRole20260906(my.role) === 'president') {
    const members = await db.all(
      'SELECT user_id AS userId FROM guild_members WHERE guild_id=? AND role!=\'president\' ORDER BY joined_at LIMIT 1',
      [my.guildId],
    );
    if (!members.length) {
      // 无成员，直接解散
      await db.run('DELETE FROM guilds WHERE id=?', [my.guildId]);
      return res.json({ ok: true, message: '公会已解散' });
    }
    // 转让会长给最早加入的成员
    const next = members[0];
    await withTransaction(async (conn) => {
      await conn.run('UPDATE guild_members SET role=\'member\' WHERE guild_id=? AND user_id=?', [my.guildId, req.user.id]);
      await conn.run('UPDATE guild_members SET role=\'president\' WHERE guild_id=? AND user_id=?', [my.guildId, next.userId]);
    });
    return res.json({ ok: true, message: '会长已转让并退出成功' });
  }
  await db.run('DELETE FROM guild_members WHERE guild_id=? AND user_id=?', [my.guildId, req.user.id]);
  return res.json({ ok: true });
});

const GUILD_UPGRADE_COST = {
  2: 20_000,
  3: 50_000,
  4: 100_000,
  5: 200_000,
};

guildRouter.post('/upgrade', async (req, res) => {
  const my = await getUserMember(req.user.id);
  if (!my) return res.status(404).json({ message: '你不在公会中' });
  if (normalizeGuildRole20260906(my.role) !== 'president') return res.status(403).json({ message: '只有会长可以升级公会' });
  if (my.level >= 5) return res.status(400).json({ message: '公会已满级' });
  const nextLevel = my.level + 1;
  const cost = GUILD_UPGRADE_COST[nextLevel];
  const profile = await db.get('SELECT gold FROM player_profiles WHERE user_id=?', [req.user.id]);
  if (!profile || Number(profile.gold) < cost) {
    return res.status(400).json({ message: `升级到Lv.${nextLevel}需要 ${cost} 金币` });
  }
  await withTransaction(async (conn) => {
    await conn.run('UPDATE player_profiles SET gold=gold-?, updated_at=CURRENT_TIMESTAMP WHERE user_id=?', [cost, req.user.id]);
    await conn.run('UPDATE guilds SET level=? WHERE id=?', [nextLevel, my.guildId]);
  });
  return res.json({ ok: true, level: nextLevel, cost });
});

guildRouter.get('/:guildId/members', async (req, res) => {
  const guildId = Number(req.params.guildId);
  if (!Number.isFinite(guildId)) return res.status(400).json({ message: '参数无效' });
  const rows = await db.all(`
    SELECT gm.user_id AS userId, gm.role, gm.joined_at AS joinedAt,
           p.nickname, p.level, p.honor
    FROM guild_members gm
    JOIN player_profiles p ON p.user_id=gm.user_id
    WHERE gm.guild_id=?
    ORDER BY CASE gm.role
      WHEN 'president' THEN 0
      WHEN 'vice_president' THEN 1
      WHEN 'elite' THEN 2
      ELSE 3 END,
      gm.joined_at
  `, [guildId]);
  return res.json({
    ok: true,
    members: rows.map((row) => {
      const role = normalizeGuildRole20260906(row.role);
      return {
        ...row,
        role,
        roleLabel: ROLE_LABEL[role] || role,
        online: isOnline(row.userId),
      };
    }),
  });
});

guildRouter.post('/:guildId/promote', async (req, res) => {
  const guildId = Number(req.params.guildId);
  const my = await getUserMember(req.user.id);
  if (!my || my.guildId !== guildId || normalizeGuildRole20260906(my.role) !== 'president') {
    return res.status(403).json({ message: '只有会长可以调整职位' });
  }
  const userId = clampInt(req.body.userId, 1, 2_000_000_000);
  const role = normalizeGuildRole20260906(req.body.role || 'member');
  if (!ROLES.has(role)) return res.status(400).json({ message: '职位无效' });
  if (role === 'president') return res.status(400).json({ message: '请用转让会长的逻辑' });
  const target = await db.get('SELECT user_id FROM guild_members WHERE guild_id=? AND user_id=?', [guildId, userId]);
  if (!target) return res.status(404).json({ message: '该成员不在公会' });
  await db.run('UPDATE guild_members SET role=? WHERE guild_id=? AND user_id=?', [role, guildId, userId]);
  return res.json({ ok: true });
});

guildRouter.get('/:guildId/warehouse', async (req, res) => {
  const guildId = Number(req.params.guildId);
  const rows = await db.all(`
    SELECT item_id AS itemId, count
    FROM guild_warehouse
    WHERE guild_id=? AND count>0
    ORDER BY item_id
  `, [guildId]);
  return res.json({ ok: true, items: rows });
});

guildRouter.post('/:guildId/warehouse/deposit', async (req, res) => {
  const guildId = Number(req.params.guildId);
  const my = await getUserMember(req.user.id);
  if (!my || my.guildId !== guildId) return res.status(403).json({ message: '只有本公会成员可以使用仓库' });
  const itemId = clampInt(req.body.itemId, 1, 100_000);
  const count = clampInt(req.body.count, 1, 10_000);
  const owned = await db.get('SELECT count FROM player_items WHERE user_id=? AND item_id=?', [req.user.id, itemId]);
  if (!owned || owned.count < count) return res.status(400).json({ message: '道具数量不足' });

  await withTransaction(async (conn) => {
    await conn.run('UPDATE player_items SET count=count-? WHERE user_id=? AND item_id=?', [count, req.user.id, itemId]);
    const existing = await conn.get('SELECT * FROM guild_warehouse WHERE guild_id=? AND item_id=?', [guildId, itemId]);
    if (existing) {
      await conn.run('UPDATE guild_warehouse SET count=count+?, updated_at=CURRENT_TIMESTAMP WHERE guild_id=? AND item_id=?', [count, guildId, itemId]);
    } else {
      await conn.run('INSERT INTO guild_warehouse(guild_id,item_id,count) VALUES(?,?,?)', [guildId, itemId, count]);
    }
  });
  return res.json({ ok: true });
});

guildRouter.post('/:guildId/warehouse/withdraw', async (req, res) => {
  const guildId = Number(req.params.guildId);
  const my = await getUserMember(req.user.id);
  if (!my || my.guildId !== guildId) return res.status(403).json({ message: '只有本公会成员可以使用仓库' });
  const itemId = clampInt(req.body.itemId, 1, 100_000);
  const count = clampInt(req.body.count, 1, 10_000);
  const stored = await db.get('SELECT * FROM guild_warehouse WHERE guild_id=? AND item_id=?', [guildId, itemId]);
  if (!stored || stored.count < count) return res.status(400).json({ message: '仓库道具不足' });

  await withTransaction(async (conn) => {
    await conn.run('UPDATE guild_warehouse SET count=count-?, updated_at=CURRENT_TIMESTAMP WHERE guild_id=? AND item_id=?', [count, guildId, itemId]);
    const existing = await conn.get('SELECT * FROM player_items WHERE user_id=? AND item_id=?', [req.user.id, itemId]);
    if (existing) {
      await conn.run('UPDATE player_items SET count=count+? WHERE user_id=? AND item_id=?', [count, req.user.id, itemId]);
    } else {
      await conn.run('INSERT INTO player_items(user_id,item_id,count) VALUES(?,?,?)', [req.user.id, itemId, count]);
    }
  });
  return res.json({ ok: true });
});
