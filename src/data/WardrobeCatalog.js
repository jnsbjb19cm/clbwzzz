export const slots = {
  suit:'套装', hair:'头发', clothes:'衣服', wings:'翅膀', hat:'帽子',
  glass:'眼镜', eye:'眼睛', face:'脸饰', neck:'项链', ring:'戒指', shoulder:'披肩', weapon:'武器',
};
export const pieces = Object.keys(slots).slice(1);
export const parade = {
  fox: {
    suit:'狐铃使', hair:'赤尾短发', clothes:'绯樱祭服', wings:'九尾流焰', hat:'狐耳结',
    glass:'神社朱镜', eye:'丹霞', face:'狐面', neck:'狐火铃', ring:'狐铃指环', shoulder:'狐火肩甲', weapon:'朱火太刀',
  },
  shark: {
    suit:'浪尖小鲨', hair:'深海浪花', clothes:'鲨鱼潜水服', wings:'碧浪双鳍', hat:'鲨鳍帽',
    glass:'浪花镜', eye:'海盐', face:'鲨牙', neck:'潮汐牙坠', ring:'白浪戒', shoulder:'鲨皮肩甲', weapon:'斩浪刃',
  },
  bee: {
    suit:'蜂蜜工坊', hair:'蜜糖卷发', clothes:'蜜罐围裙', wings:'透明蜂翼', hat:'采蜜帽',
    glass:'蜂房眼镜', eye:'花蜜', face:'小蜜蜂', neck:'金蜜坠', ring:'蜂巢戒', shoulder:'蜜蜡护肩', weapon:'蜂针剑',
  },
  lotus: {
    suit:'荷塘听雨', hair:'碧玉发髻', clothes:'荷风小衫', wings:'并蒂莲', hat:'莲华冠',
    glass:'荷塘镜', eye:'青竹', face:'荷花', neck:'莲心坠', ring:'芙蓉戒', shoulder:'莲叶披肩', weapon:'荷露剑',
  },
  raven: {
    suit:'暮鸦信使', hair:'黑莓碎发', clothes:'夜鸦礼服', wings:'暮色鸦羽', hat:'乌羽冠',
    glass:'鸦羽镜', eye:'紫晶', face:'乌鸦', neck:'黑羽银链', ring:'鸦瞳戒', shoulder:'黑羽肩甲', weapon:'夜鸦短剑',
  },
  lemon: {
    suit:'柠檬汽水', hair:'青柠短发', clothes:'气泡夏装', wings:'冰镇柠檬', hat:'柠檬遮阳帽',
    glass:'汽水镜', eye:'青柠', face:'柠檬片', neck:'柠檬冰坠', ring:'苏打戒', shoulder:'糖霜披肩', weapon:'青柠冰刀',
  },
  frost: {
    suit:'雪原白狼', hair:'银霜发', clothes:'雪狼皮袄', wings:'雪原风', hat:'狼耳绒帽',
    glass:'雪地镜', eye:'霜灰', face:'白狼', neck:'狼牙坠', ring:'冰原戒', shoulder:'白狼护肩', weapon:'冰牙剑',
  },
  puff: {
    suit:'棉花糖', hair:'奶油卷发', clothes:'云朵睡衣', wings:'彩糖云', hat:'彩云帽',
    glass:'奶糖镜', eye:'粉雾', face:'云朵', neck:'软糖坠', ring:'云糖戒', shoulder:'糖果披肩', weapon:'砂糖短剑',
  },
  tiger: {
    suit:'虎头小将', hair:'虎纹发', clothes:'猛虎拳装', wings:'斑斓虎翼', hat:'虎头帽',
    glass:'猫眼镜', eye:'琥珀', face:'虎爪', neck:'武馆铜牌', ring:'虎爪戒', shoulder:'虎首肩甲', weapon:'下山虎',
  },
  orchid: {
    suit:'兰蝶谷', hair:'紫藤卷发', clothes:'幽兰春衫', wings:'兰蝶轻翼', hat:'兰花发带',
    glass:'花蝶镜', eye:'丁香', face:'紫蝶', neck:'双蝶坠', ring:'蝶舞戒', shoulder:'幽兰披肩', weapon:'蝴蝶剑',
  },
  astro: {
    suit:'观星人', hair:'碎星蓝发', clothes:'观星斗篷', wings:'星轨飞翼', hat:'星图帽',
    glass:'星象镜', eye:'星海', face:'星月', neck:'月牙坠', ring:'星环', shoulder:'天球护肩', weapon:'七星剑',
  },
  chess: {
    suit:'红心棋局', hair:'黑白挑染', clothes:'棋盘礼服', wings:'黑白棋翼', hat:'红心王冠',
    glass:'棋盘镜', eye:'红酒', face:'红心', neck:'王后之心', ring:'红心戒', shoulder:'骑士护肩', weapon:'王棋剑',
  },
};
const collection = {
  pirate: {
    suit:'红帆海盗', hair:'酒红卷发', clothes:'海盗长衣', wings:'黑帆之翼', hat:'骷髅船帽',
    glass:'海盗圆镜', eye:'石榴红', face:'交叉刀痕', neck:'船长金币', ring:'骷髅戒', shoulder:'流苏肩章', weapon:'海盗弯刀',
  },
  bunny: {
    suit:'白兔物语', hair:'白绒卷发', clothes:'胡萝卜棉衣', wings:'桃心羽翼', hat:'垂耳兔帽',
    glass:'兔耳心镜', eye:'蔷薇粉', face:'桃心印', neck:'垂耳兔坠', ring:'粉兔戒', shoulder:'绒球披肩', weapon:'兔兔短剑',
  },
  spark: {
    suit:'闪电车手', hair:'电光短发', clothes:'赛道夹克', wings:'雷光翼', hat:'闪电球帽',
    glass:'极速风镜', eye:'电光蓝', face:'闪电印', neck:'雷光吊坠', ring:'闪电戒', shoulder:'车手肩甲', weapon:'雷光刃',
  },
  baker: {
    suit:'甜品师', hair:'焦糖卷发', clothes:'甜心围裙', wings:'奶油脆翼', hat:'甜品师帽',
    glass:'樱桃圆镜', eye:'蜂蜜金', face:'双樱桃', neck:'樱桃项链', ring:'蛋糕戒', shoulder:'巧克力肩饰', weapon:'薄荷糖杖',
  },
  gear: {
    suit:'发条工匠', hair:'栗棕侧分', clothes:'工匠皮衣', wings:'发条蝠翼', hat:'铜镜礼帽',
    glass:'黄铜护目镜', eye:'青铜棕', face:'齿轮印', neck:'黄铜齿轮', ring:'齿轮戒', shoulder:'机械肩甲', weapon:'齿轮锯',
  },
  maple: {
    suit:'枫林忍者', hair:'橘红乱发', clothes:'红枫忍装', wings:'秋枫翼', hat:'枫叶护额',
    glass:'枫叶猫眼镜', eye:'柿子橙', face:'枫叶印', neck:'红枫吊坠', ring:'枫叶戒', shoulder:'红枫披肩', weapon:'枫叶太刀',
  },
  coral: {
    suit:'珍珠海湾', hair:'海蓝卷发', clothes:'潮汐礼服', wings:'飞鱼之翼', hat:'贝壳王冠',
    glass:'珍珠镜', eye:'海水蓝', face:'小贝壳', neck:'珍珠贝坠', ring:'贝壳戒', shoulder:'海螺肩甲', weapon:'潮汐三叉戟',
  },
  joker: {
    suit:'马戏团', hair:'紫葡萄卷', clothes:'方格戏服', wings:'铃铛双翼', hat:'双角铃帽',
    glass:'五角星镜', eye:'葡萄紫', face:'紫菱印', neck:'紫晶坠', ring:'菱晶戒', shoulder:'彩铃披肩', weapon:'方片剑',
  },
  sleuth: {
    suit:'雾都侦探', hair:'可可短发', clothes:'格纹风衣', wings:'夜枭之翼', hat:'猎鹿帽',
    glass:'怀旧方镜', eye:'烟灰色', face:'猫爪印', neck:'怀表项链', ring:'放大镜戒', shoulder:'格纹披肩', weapon:'时钟细剑',
  },
  drake: {
    suit:'黑龙守卫', hair:'赤黑挑染', clothes:'黑龙鳞甲', wings:'赤龙翼', hat:'龙角盔',
    glass:'龙角镜', eye:'暗红', face:'龙爪痕', neck:'龙牙吊坠', ring:'龙爪戒', shoulder:'黑龙肩铠', weapon:'龙牙巨剑',
  },
  mint: {
    suit:'薄荷药师', hair:'薄荷乱发', clothes:'药师外套', wings:'薄荷蝶翼', hat:'药师软帽',
    glass:'六角镜', eye:'翡翠绿', face:'水滴印', neck:'药水瓶坠', ring:'药瓶戒', shoulder:'绿晶肩甲', weapon:'绿晶魔杖',
  },
  briar: {
    suit:'玫瑰骑士', hair:'蜜金编发', clothes:'玫瑰礼甲', wings:'玫瑰花翼', hat:'蔷薇花冠',
    glass:'玫瑰花镜', eye:'紫罗兰', face:'玫瑰印', neck:'玫瑰项链', ring:'红玫瑰戒', shoulder:'蔷薇肩甲', weapon:'玫瑰圣剑',
  },
};
export const carnival = {
  koi: {
    suit:'锦鲤花火', hair:'橘白挑染', clothes:'花火祭衣', wings:'锦鲤长尾', hat:'游鱼发带',
    glass:'水纹镜', eye:'蜜橘', face:'小锦鲤', neck:'红绳鱼坠', ring:'鱼鳞戒', shoulder:'浪花肩衣', weapon:'跃龙门',
  },
  sprout: {
    suit:'橡果巡林员', hair:'苔绿卷发', clothes:'巡林短装', wings:'橡叶双翼', hat:'嫩芽帽',
    glass:'叶脉镜', eye:'橄榄', face:'橡果', neck:'橡果吊坠', ring:'树芽戒', shoulder:'树叶披肩', weapon:'森林短剑',
  },
  bat: {
    suit:'古堡夜宴', hair:'葡萄酒红', clothes:'夜宴礼服', wings:'赤月蝠翼', hat:'夜蝠头饰',
    glass:'蝙蝠镜', eye:'石榴酒', face:'小夜蝠', neck:'血晶坠', ring:'夜宴指环', shoulder:'古堡披风', weapon:'暮色尖牙',
  },
  plum: {
    suit:'踏雪寻梅', hair:'乌木盘发', clothes:'梅纹锦衣', wings:'梅花折扇', hat:'红梅冠',
    glass:'梅枝镜', eye:'朱砂', face:'五瓣梅', neck:'梅花扣', ring:'暗香戒', shoulder:'绣梅披肩', weapon:'折梅剑',
  },
  corgi: {
    suit:'森林邮差', hair:'奶茶卷发', clothes:'邮差制服', wings:'飞信羽翼', hat:'柯基邮帽',
    glass:'信使眼镜', eye:'榛子', face:'信封', neck:'火漆吊坠', ring:'信使戒', shoulder:'邮戳肩章', weapon:'回信短剑',
  },
  dj: {
    suit:'霓虹音浪', hair:'极光挑染', clothes:'街头节拍', wings:'电音双翼', hat:'霓虹耳机',
    glass:'调音镜', eye:'电紫', face:'音符', neck:'随身听', ring:'音轨戒', shoulder:'音箱护肩', weapon:'霓虹声刃',
  },
  crane: {
    suit:'云间白鹤', hair:'银丝墨发', clothes:'鹤羽长衣', wings:'丹顶鹤羽', hat:'白鹤冠',
    glass:'鹤羽镜', eye:'银灰', face:'纸鹤', neck:'云鹤链', ring:'鹤翎戒', shoulder:'白羽肩衣', weapon:'云上剑',
  },
  moth: {
    suit:'月光飞蛾', hair:'蓝莓卷发', clothes:'月蛾舞衣', wings:'月蛾鳞翅', hat:'月蛾发饰',
    glass:'月斑镜', eye:'靛蓝', face:'小飞蛾', neck:'月翅吊坠', ring:'萤光戒', shoulder:'幻彩披肩', weapon:'月光刃',
  },
  pumpkin: {
    suit:'南瓜夜游', hair:'烤南瓜卷', clothes:'夜游披风', wings:'南瓜灯翼', hat:'南瓜礼帽',
    glass:'糖果镜', eye:'南瓜糖', face:'鬼脸灯', neck:'南瓜灯坠', ring:'捣蛋戒', shoulder:'夜游护肩', weapon:'南瓜短剑',
  },
  bamboo: {
    suit:'竹林听风', hair:'青墨长发', clothes:'竹纹轻衫', wings:'翠竹画卷', hat:'青竹头饰',
    glass:'竹节镜', eye:'翠竹', face:'竹叶', neck:'平安竹坠', ring:'竹节戒', shoulder:'竹叶护肩', weapon:'青竹剑',
  },
  orca: {
    suit:'虎鲸号', hair:'深蓝白浪', clothes:'远洋水手服', wings:'虎鲸破浪', hat:'虎鲸水手帽',
    glass:'远洋镜', eye:'群青', face:'虎鲸', neck:'水手锚链', ring:'船锚戒', shoulder:'海浪肩章', weapon:'破浪剑',
  },
  clock: {
    suit:'钟楼守时人', hair:'肉桂卷发', clothes:'钟楼正装', wings:'摆钟机翼', hat:'怀表礼帽',
    glass:'黄铜镜', eye:'焦糖', face:'时钟', neck:'怀表链', ring:'齿轮戒', shoulder:'钟楼肩甲', weapon:'分针剑',
  },
};
export const modelHats = {...parade,...carnival};
export const themed = {...collection,...modelHats};
export function seriesClass(id) {
  if (Object.hasOwn(carnival,id)) return ' wd-series wd-carnival';
  if (Object.hasOwn(parade,id)) return ' wd-series wd-parade';
  return Object.hasOwn(collection,id) ? ' wd-series' : '';
}
export const sets = {
  base: { suit:'初行旅者', hair:'自然发型', clothes:'旅行便装', eye:'原色' },
  leaf: { suit:'绿叶游侠', hair:'林间晨风', clothes:'游侠轻甲', wings:'翠羽之翼', hat:'金羽猎帽',
    eye:'碧玉', glass:'琥珀圆镜', face:'青叶印', neck:'翡翠吊坠', ring:'绿宝石戒' },
  ice: { suit:'寒冰法师', hair:'霜月银冠', clothes:'寒霜法袍', wings:'冰晶之翼', hat:'雪绒尖帽',
    eye:'冰蓝', glass:'银边眼镜', face:'霜花印', neck:'寒星吊坠', ring:'蓝宝石戒' },
  blaze:{suit:'赤焰少侠',clothes:'流火短打',hat:'赤焰头巾',wings:'火凤双翼'},
  sail:{suit:'白帆船长',clothes:'白帆礼服',hat:'船长帽',wings:'巡航飞翼'},
  peach:{suit:'樱花祭',clothes:'花见和服',hat:'樱花发箍',wings:'春樱双翼'},
  panda:{suit:'熊猫小侠',clothes:'熊猫练功服',hat:'熊猫绒帽',wings:'翠竹之翼'},
  lunar:{suit:'月夜魔法师',clothes:'星月长袍',hat:'弯月巫师帽',wings:'星月蝠翼'},
  dune:{suit:'金沙王朝',clothes:'金沙祭服',hat:'赤玉金冠',wings:'圣甲虫之翼'},
  ...themed,
  night:{suit:'夜幕剑士',hair:'夜蓝流光',clothes:'夜幕礼服',hat:'星夜冠'},
  angel:{wings:'天使之翼'}, elf:{wings:'精灵之翼'}, demon:{wings:'恶魔之翼'},
  royal:{ring:'王者指环',neck:'王者项链'},
  ruby:{ring:'焰心戒'}, amethyst:{ring:'紫蝠戒'}, solar:{ring:'朝阳戒'},
  rose:{ring:'落樱戒'}, pearl:{ring:'潮汐珠戒'}, dragon:{ring:'龙瞳戒'},
};

const legacy = new Map([
  [24001,{slot:'wings',id:'angel'}], [24002,{slot:'wings',id:'elf'}], [24003,{slot:'wings',id:'demon'}],
  [25001,{slot:'suit',id:'night'}], [26001,{slot:'ring',id:'royal'}], [27001,{slot:'neck',id:'royal'}],
]);
const armors = {nature:'自然',sea:'海洋',mystic:'神秘',sun:'阳光',divine:'神圣'};
Object.entries(armors).forEach(([id,name],i)=>{
  sets[id]={suit:name+'骑士',hat:name+'战盔',clothes:name+'战甲',shoulder:name+'披肩',weapon:name+'之剑'};
  for(const [first,slot] of [[20001,'hat'],[21001,'clothes'],[22001,'shoulder'],[23001,'weapon']]) {
    legacy.set(first+i,{slot,id});
  }
});
export const legacyItem = itemId => legacy.get(Number(itemId));
export function choices(slot) {
  const ids=Object.keys(sets).filter(id=>id!=='base' && sets[id][slot]);
  ids.splice(2,0,'base');
  return ids;
}

export function preset(model,id) {
  const result={model,...Object.fromEntries(pieces.map(key=>[key,'base']))};
  if (Object.hasOwn(armors,id)) return {...result,clothes:id,hat:id,shoulder:id,weapon:id};
  if (Object.hasOwn(themed,id)) {
    return {...result,hair:id,clothes:id,wings:id,hat:id,weapon:id,ring:id,
      ...(Object.hasOwn(carnival,id) ? {neck:id,eye:id} : {})};
  }
  // Keep the original ranger and mage presets bareheaded.
  const set=sets[id];
  return {...result,hair:set.hair ? id : 'base',clothes:id,wings:set.wings ? id : 'base',
    hat:set.hat && id!=='leaf' && id!=='ice' ? id : 'base'};
}
export function outfit(value, player) {
  const female = ['female','女','2'].includes(String(player?.gender ?? player?.sex ?? ''));
  const model = ['male','female'].includes(value?.model) ? value.model : female ? 'female' : 'male';
  const result = preset(model,'base');
  for (const key of pieces) {
    const id = value?.[key];
    if (typeof id==='string' && Object.hasOwn(sets,id) && sets[id][key]) result[key]=id;
  }
  return result;
}
