export const USER_REMARK_CACHE_KEY = 'coolapk_user_remark_cache';

export const RATING_FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'app', label: '只看应用' },
  { key: 'digital', label: '只看数码' },
];

export const getFollowCount = (p: any) => p?.follow ?? p?.followNum ?? p?.follow_num ?? 0;
export const getFansCount = (p: any) => p?.fans ?? p?.fansNum ?? p?.fans_num ?? 0;
export const getLikeCount = (p: any) => p?.be_like_num ?? p?.likeNum ?? 0;
export const isFlag = (value: unknown) => value === true || value === 1 || value === '1';

export const getGenderIcon = (p: any) => {
  const gender = p?.gender ?? p?.userInfo?.gender;
  if (gender === 1 || gender === '1') return 'fas fa-mars gender-mars';
  if (gender === 0 || gender === '0' || gender === 2) return 'fas fa-venus gender-venus';
  return 'fas fa-user';
};

export const getGenderLabel = (p: any) => {
  const gender = p?.gender ?? p?.userInfo?.gender;
  if (gender === 1 || gender === '1') return '男';
  if (gender === 0 || gender === '0' || gender === 2) return '女';
  return '';
};

export const getGenderAgeTag = (p: any) => {
  const info = p?.userInfo || {};
  const direct = p?.age_group ?? p?.ageGroup ?? p?.age_tag ?? p?.ageTag ?? p?.age_group_tag
    ?? info.age_group ?? info.ageGroup ?? info.age_tag ?? info.ageTag ?? info.age_group_tag;
  if (direct) return String(direct);

  // APK r93.m61204：出生年份按 5 年分组显示，例如 1995 -> 95后。
  const birthYear = Number(p?.birthyear ?? p?.birthYear ?? p?.birth_year
    ?? info.birthyear ?? info.birthYear ?? info.birth_year ?? 0);
  if (!Number.isFinite(birthYear) || birthYear <= 0) return '';
  const cohort = (birthYear - (birthYear % 5)) % 100;
  return `${String(cohort).padStart(2, '0')}后`;
};

export const getAstroTag = (p: any) => {
  const info = p?.userInfo || {};
  const direct = p?.astro ?? p?.constellation ?? p?.zodiacSign ?? p?.zodiac_sign
    ?? info.astro ?? info.constellation ?? info.zodiacSign ?? info.zodiac_sign;
  if (direct) return String(direct);

  const month = Number(p?.birthmonth ?? p?.birthMonth ?? p?.birth_month
    ?? info.birthmonth ?? info.birthMonth ?? info.birth_month ?? 0);
  const day = Number(p?.birthday ?? p?.birthDay ?? p?.birth_day
    ?? info.birthday ?? info.birthDay ?? info.birth_day ?? 0);
  if (!Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12 || day < 1 || day > 31) return '';
  const signs = [
    ['摩羯座', 1, 19], ['水瓶座', 2, 18], ['双鱼座', 3, 20], ['白羊座', 4, 19],
    ['金牛座', 5, 20], ['双子座', 6, 21], ['巨蟹座', 7, 22], ['狮子座', 8, 22],
    ['处女座', 9, 22], ['天秤座', 10, 23], ['天蝎座', 11, 22], ['射手座', 12, 21],
  ] as const;
  const index = signs.findIndex(([, endMonth, endDay]) => month === endMonth && day <= endDay);
  return index >= 0 ? signs[index][0] : (month === 12 ? '摩羯座' : signs[month - 1][0]);
};

export const getBirthdayLabel = (p: any) => {
  const info = p?.userInfo || {};
  const year = Number(p?.birthyear ?? p?.birthYear ?? p?.birth_year ?? info.birthyear ?? info.birthYear ?? info.birth_year ?? 0);
  const month = Number(p?.birthmonth ?? p?.birthMonth ?? p?.birth_month ?? info.birthmonth ?? info.birthMonth ?? info.birth_month ?? 0);
  const day = Number(p?.birthday ?? p?.birthDay ?? p?.birth_day ?? info.birthday ?? info.birthDay ?? info.birth_day ?? 0);

  if (year > 0 && month > 0 && day > 0) {
    const currentYear = new Date().getFullYear();
    const age = currentYear - year;
    return `${year}年${month}月${day}日${age > 0 ? ` (${age}岁)` : ''}`;
  }
  if (year > 0 && month > 0) {
    return `${year}年${month}月`;
  }
  if (year > 0) {
    const currentYear = new Date().getFullYear();
    const age = currentYear - year;
    const cohort = (year - (year % 5)) % 100;
    return `${year}年 (${String(cohort).padStart(2, '0')}后${age > 0 ? ` · ${age}岁` : ''})`;
  }
  if (month > 0 && day > 0) {
    return `${month}月${day}日`;
  }
  return '';
};

export function extractUserRemarks(response: any): any[] {
  const data = response?.data ?? response;
  if (Array.isArray(data)) return data;
  for (const key of ['data', 'list', 'items', 'entities', 'rows', 'userRemarkList', 'user_remark_list', 'remarkList', 'remarks']) {
    if (Array.isArray(data?.[key])) return data[key];
  }
  return [];
}

export function getCachedUserRemark(accountUid: string, uid: string): string {
  try {
    const parsed = JSON.parse(localStorage.getItem(USER_REMARK_CACHE_KEY) || '{}');
    const cache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    return String(cache[accountUid]?.[uid] || '').trim();
  } catch {
    return '';
  }
}

export function cacheUserRemark(accountUid: string, uid: string, remarkName: string) {
  try {
    const parsed = JSON.parse(localStorage.getItem(USER_REMARK_CACHE_KEY) || '{}');
    const cache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    const accountCache = cache?.[accountUid] && typeof cache[accountUid] === 'object' ? { ...cache[accountUid] } : {};
    if (remarkName) accountCache[uid] = remarkName;
    else delete accountCache[uid];
    cache[accountUid] = accountCache;
    localStorage.setItem(USER_REMARK_CACHE_KEY, JSON.stringify(cache));
  } catch (error) {
    console.warn('保存本地用户备注失败:', error);
  }
}

export const formatRegisterDate = (ts: any) => {
  try {
    if (!ts) return '';
    const num = Number(ts);
    if (isNaN(num) || num <= 0) return '';
    const date = new Date(num * 1000);
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const day = date.getDate();
    return `${year}年${month}月${day}日`;
  } catch {
    return '';
  }
};

export const getRegDaysTag = (p: any) => {
  try {
    const ts = p?.regdate || p?.regDate || p?.userInfo?.regdate || p?.userInfo?.regDate;
    if (!ts) return '';
    const num = Number(ts);
    if (isNaN(num) || num <= 0) return '';
    const diffDays = Math.floor((Date.now() - num * 1000) / (86400 * 1000));
    if (diffDays > 365) {
      const years = (diffDays / 365.25).toFixed(1).replace(/\.0$/, '');
      return `酷龄 ${years}年`;
    }
    if (diffDays > 0) return `酷安第${diffDays}天`;
    return '';
  } catch { return ''; }
};

export const getIpLocationTag = (p: any) => {
  const info = p?.userInfo || {};
  const loc = p?.ip_location || p?.ipLocation || p?.ip_region || p?.ipRegion || info.ip_location || info.ipLocation || info.ip_region || info.ipRegion;
  if (loc && String(loc).trim() && String(loc).trim() !== '未知' && String(loc).trim() !== '保密' && String(loc).trim() !== '未公开') {
    return String(loc).trim();
  }
  return '';
};

export const getVerifyBadgeTag = (p: any) => {
  const info = p?.userInfo || {};
  const title = p?.verify_title || p?.verifyTitle || p?.verify_show_name || info.verify_title || info.verifyTitle;
  if (title && String(title).trim()) return String(title).trim();
  if (p?.isDeveloper || info.isDeveloper) return '认证开发者';
  return '';
};

export const getCityTag = (p: any) => {
  const info = p?.userInfo || {};
  const city = p?.city || p?.province || p?.location || info.city || info.province || info.location;
  if (city && String(city).trim() && String(city).trim() !== '保密' && String(city).trim() !== '未知' && String(city).trim() !== '未公开') {
    return String(city).trim();
  }
  return '';
};

export const getAvatarUrlByUid = (uid: any) => {
  try {
    if (!uid) return '';
    const strUid = String(uid);
    const padded = strUid.padStart(9, '0');
    return `https://avatar.coolapk.com/data/${padded.slice(0, 3)}/${padded.slice(3, 5)}/${padded.slice(5, 7)}/${strUid.slice(-2)}_avatar_middle.jpg`;
  } catch { return ''; }
};

export const getAvatarBigUrl = (p: any) => {
  const source = String(p?.userAvatar || p?.avatar || getAvatarUrlByUid(p?.uid) || '');
  return source.replace(/_(middle|small)(\.[a-z0-9]+)$/i, '_big$2');
};

export const formatLoginTime = (ts: any) => {
  try {
    if (!ts) return '刚刚';
    const numTs = Number(ts);
    if (isNaN(numTs) || numTs <= 0) return '刚刚';
    const date = new Date(numTs * 1000);
    const diffSec = Math.floor((new Date().getTime() - date.getTime()) / 1000);
    if (diffSec < 60) return '刚刚';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}分钟前`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}小时前`;
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  } catch { return '刚刚'; }
};
