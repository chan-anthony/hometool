import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type Language = "zh-Hant" | "en";

const LANG_STORAGE_KEY = "home_tools_language";

const translations = {
  "zh-Hant": {
    // App shell
    appTitle: "家庭小工具",
    pageTitle: "家庭小工具 — 洗衣與洗碗",
    loadingApp: "載入中...",
    retry: "重試",
    connectError: "無法連線到伺服器",
    navLaundry: "洗衣",
    navDishes: "洗碗",
    navSettings: "設定",
    navSettingsFull: "家庭與設定",

    // Onboarding when no users exist
    welcomeTitle: "歡迎使用家庭小工具",
    welcomeDesc: "請先新增第一位家庭成員，即可開始記錄洗衣與洗碗排班。",
    addFirstMemberPlaceholder: "例如：媽媽、爸爸、小明",
    addMemberBtn: "新增",

    // Laundry
    laundryPriorityTitle: "洗衣優先順序（越久沒洗優先權越高）",
    reminderAnchor: "提醒基準：00:00",
    neverWashedHighest: "尚未洗過（最高優先）",
    neverWashed: "尚未洗過",
    lastWashPrefix: "上次：",
    prevMonth: "上個月",
    nextMonth: "下個月",
    today: "今天",
    open: "空閒",
    scheduled: "已預約",
    washed: "已洗完",
    waitingMore: (n: number) => `+${n} 人候補`,
    refreshingCalendar: "更新月曆中...",
    selectedDate: "已選日期",
    wantToWashTitle: "想洗衫（點擊成員立即預約 / 取消）",
    wantToWashBtn: "想洗衫",
    requestedTapCancel: "已預約（點此取消）",
    markWashedTitle: "已洗完（點擊成員標記完成）",
    markWashedBtn: "標記已洗",
    washedByLabel: (name: string) => `已由 ${name} 洗完`,
    undoWashed: "取消已洗標記",
    priorityQueue: "優先順序名單",
    noRequestsYet: (date: string) => `${date} 尚未有人預約。`,
    prevWashAgo: (date: string, days: number | null) =>
      days !== null ? `上次洗：${date}（${days} 天前）` : `上次洗：${date}`,
    neverWashedBefore: "以前尚未洗過",
    getsDate: "優先使用",
    waitlistRank: (rank: number) => `候補 #${rank}`,
    recentLaundryHistory: "最近洗衣紀錄",
    noCompletedWashes: "尚未有已完成的洗衣紀錄。",
    noUsersHint: "尚未有家庭成員，請先到「設定」新增成員。",
    goToSettings: "前往設定",
    loadLaundryError: "無法載入洗衣排程",
    actionFailed: "操作失敗",

    // Dishes
    lunchDishes: "午餐洗碗",
    dinnerDishes: "晚餐洗碗",
    lunch: "午餐",
    dinner: "晚餐",
    all: "全部",
    nextDishwasher: "下一位洗碗",
    countLabel: (n: number) => `次數：${n}`,
    lastLabel: (date: string) => `上次：${date}`,
    noActiveMembers: (meal: string) => `目前沒有成員參加${meal}輪班，請到設定開啟。`,
    quickTapWhoWashed: (meal: string) => `一鍵記錄：誰洗了今天${meal}？`,
    tapToLog: "點此記錄",
    todayLogged: "今日已記：",
    rotationStandings: "輪班順序（次數少 → 最久沒洗）",
    activeCount: (n: number) => `${n} 人輪班`,
    noParticipants: "尚未有成員參加。",
    nextBadge: "下一位",
    lastMealWash: (meal: string, date: string, days: number | null) =>
      days !== null ? `上次${meal}：${date}（${days} 天前）` : `上次${meal}：${date}`,
    neverWashedMeal: (meal: string) => `尚未洗過${meal}`,
    washesUnit: "次",
    adjLabel: (actual: number, offset: number) => `${actual} + ${offset} 調整`,
    loadingDishes: "載入洗碗輪班中...",
    noDataAvailable: "目前沒有資料。",
    logDishWashTitle: "補記洗碗紀錄",
    logDishWashDesc: "為自己或其他家人補記任一天的午餐或晚餐洗碗。",
    whoWashed: "誰洗的？",
    dateLabel: "日期",
    mealLabel: "餐別",
    noteOptional: "備註（選填）",
    notePlaceholder: "例如：家庭聚餐",
    saveDishWash: "儲存洗碗紀錄",
    recentDishHistory: "最近洗碗紀錄",
    noDishLogs: "尚未有洗碗紀錄。",
    deleteLogTitle: "刪除紀錄",
    loadDishesError: "無法載入洗碗資料",
    logDishError: "無法記錄洗碗",
    deleteLogError: "無法刪除紀錄",

    // Settings
    languageTitle: "介面語言",
    languageDesc: "切換應用程式顯示語言（預設為繁體中文）",
    langZhHant: "繁體中文",
    langEn: "English",
    ntfyInfoTitle: "ntfy 推播與排程資訊",
    ntfyServerUrl: "ntfy 伺服器網址",
    serverTimezone: "伺服器時區",
    washingDateAnchor: "洗衣日期提醒基準",
    localMidnight: "當地時間 00:00",
    loadingEllipsis: "載入中...",
    addFamilyMemberTitle: "新增家庭成員",
    nameLabel: "名稱",
    namePlaceholder: "例如：小明",
    ntfyTopicLabel: "ntfy 主題（在 ntfy App 訂閱）",
    ntfyTopicShort: "ntfy 主題",
    ntfyTopicPlaceholder: "例如：home-laundry-ming",
    notifyLeadLabel: "00:00 前幾小時提醒",
    laundryReminderHours: "洗衣提醒（00:00 前小時數）",
    joinLunchDishes: "參加午餐洗碗",
    joinDinnerDishes: "參加晚餐洗碗",
    addMemberSubmit: "新增成員",
    newMemberOffsetHint:
      "新成員加入現有洗碗輪班時，會自動對齊目前最低次數，避免剛加入就連續洗碗。",
    save: "儲存",
    saved: "已儲存",
    test: "測試",
    sending: "發送中...",
    reminderPresets: "快速預設：",
    presetAtMidnight: "00:00 準時",
    presetHoursBefore: (h: number) => `前 ${h} 小時`,
    preset1Day: "前 1 天 (24h)",
    preset2Days: "前 2 天 (48h)",
    deleteMemberTitle: "刪除成員",
    deleteMemberConfirm: (name: string) =>
      `確定要刪除「${name}」以及其所有洗衣與洗碗紀錄嗎？`,
    saveUserError: "無法儲存成員設定",
    testPushError: "無法發送測試推播",
    deleteUserError: "無法刪除成員",
    createUserError: "無法新增成員",
  },
  en: {
    // App shell
    appTitle: "Home Tools",
    pageTitle: "Home Tools — Laundry & Dishes",
    loadingApp: "Loading Home Tools...",
    retry: "Retry",
    connectError: "Failed to connect to server",
    navLaundry: "Laundry",
    navDishes: "Dishes",
    navSettings: "Settings",
    navSettingsFull: "Family & Settings",

    // Onboarding when no users exist
    welcomeTitle: "Welcome to Home Tools",
    welcomeDesc: "Add your first family member below to start tracking laundry and dishes.",
    addFirstMemberPlaceholder: "e.g. Mom, Dad, Anthony",
    addMemberBtn: "Add",

    // Laundry
    laundryPriorityTitle: "Laundry Priority (Longest Since Last Wash Wins)",
    reminderAnchor: "Reminder anchor: 00:00",
    neverWashedHighest: "Never washed (highest priority)",
    neverWashed: "Never washed",
    lastWashPrefix: "Last: ",
    prevMonth: "Previous month",
    nextMonth: "Next month",
    today: "Today",
    open: "Open",
    scheduled: "Scheduled",
    washed: "Washed",
    waitingMore: (n: number) => `+${n} waiting`,
    refreshingCalendar: "Refreshing calendar...",
    selectedDate: "Selected Date",
    wantToWashTitle: "Want to Wash (Tap Name to Request / Cancel)",
    wantToWashBtn: "Want to Wash",
    requestedTapCancel: "Requested (Tap to Cancel)",
    markWashedTitle: "Mark as Washed (Tap Name When Done)",
    markWashedBtn: "Mark Washed",
    washedByLabel: (name: string) => `Washed by ${name}`,
    undoWashed: "Undo Washed Status",
    priorityQueue: "Priority Queue",
    noRequestsYet: (date: string) => `No one has requested ${date} yet.`,
    prevWashAgo: (date: string, days: number | null) =>
      days !== null ? `Prev wash: ${date} (${days}d ago)` : `Prev wash: ${date}`,
    neverWashedBefore: "Never washed before",
    getsDate: "Gets Date",
    waitlistRank: (rank: number) => `Waitlist #${rank}`,
    recentLaundryHistory: "Recent Laundry History",
    noCompletedWashes: "No completed washes logged yet.",
    noUsersHint: "No family members yet. Add members in Settings first.",
    goToSettings: "Go to Settings",
    loadLaundryError: "Failed to load laundry schedule",
    actionFailed: "Action failed",

    // Dishes
    lunchDishes: "Lunch Dishes",
    dinnerDishes: "Dinner Dishes",
    lunch: "Lunch",
    dinner: "Dinner",
    all: "All",
    nextDishwasher: "Next Dishwasher",
    countLabel: (n: number) => `Count: ${n}`,
    lastLabel: (date: string) => `Last: ${date}`,
    noActiveMembers: (meal: string) =>
      `No active members in ${meal} rotation yet. Enable in Settings.`,
    quickTapWhoWashed: (meal: string) => `1-Tap Log: Who washed today's ${meal}?`,
    tapToLog: "Tap to log",
    todayLogged: "Today logged:",
    rotationStandings: "Rotation Standings (Lowest Count → Longest Idle)",
    activeCount: (n: number) => `${n} active`,
    noParticipants: "No participants yet.",
    nextBadge: "Next",
    lastMealWash: (meal: string, date: string, days: number | null) =>
      days !== null ? `Last ${meal}: ${date} (${days}d ago)` : `Last ${meal}: ${date}`,
    neverWashedMeal: (meal: string) => `Never washed ${meal}`,
    washesUnit: "washes",
    adjLabel: (actual: number, offset: number) => `${actual} + ${offset} adj`,
    loadingDishes: "Loading dishwashing rotation...",
    noDataAvailable: "No data available.",
    logDishWashTitle: "Log a Dish Wash",
    logDishWashDesc: "Mark any date as Lunch or Dinner for any family member.",
    whoWashed: "Who washed?",
    dateLabel: "Date",
    mealLabel: "Meal",
    noteOptional: "Note (optional)",
    notePlaceholder: "e.g. Big family dinner",
    saveDishWash: "Save Dish Wash",
    recentDishHistory: "Recent Dishwashing History",
    noDishLogs: "No dish wash logs yet.",
    deleteLogTitle: "Delete log",
    loadDishesError: "Failed to load dishwashing data",
    logDishError: "Failed to log dish wash",
    deleteLogError: "Failed to delete log",

    // Settings
    languageTitle: "Language",
    languageDesc: "Choose display language (Traditional Chinese by default)",
    langZhHant: "繁體中文",
    langEn: "English",
    ntfyInfoTitle: "ntfy Push & Schedule Info",
    ntfyServerUrl: "ntfy Server URL",
    serverTimezone: "Server Timezone",
    washingDateAnchor: "Washing Date Anchor",
    localMidnight: "00:00 Local Time",
    loadingEllipsis: "Loading...",
    addFamilyMemberTitle: "Add Family Member",
    nameLabel: "Name",
    namePlaceholder: "e.g. Alice",
    ntfyTopicLabel: "ntfy Topic (subscribe in ntfy app)",
    ntfyTopicShort: "ntfy Topic",
    ntfyTopicPlaceholder: "e.g. home-laundry-alice",
    notifyLeadLabel: "Notify Hours Before 00:00",
    laundryReminderHours: "Laundry Reminder (hours before 00:00)",
    joinLunchDishes: "Join Lunch Dishes",
    joinDinnerDishes: "Join Dinner Dishes",
    addMemberSubmit: "Add Member",
    newMemberOffsetHint:
      "New members joining an existing dish rotation automatically start at the current group minimum count so they aren't stuck washing consecutively.",
    save: "Save",
    saved: "Saved",
    test: "Test",
    sending: "Sending...",
    reminderPresets: "Reminder presets:",
    presetAtMidnight: "At 00:00",
    presetHoursBefore: (h: number) => `${h}h before`,
    preset1Day: "1 day (24h)",
    preset2Days: "2 days (48h)",
    deleteMemberTitle: "Delete member",
    deleteMemberConfirm: (name: string) =>
      `Delete "${name}" and all their laundry & dish logs?`,
    saveUserError: "Failed to save user",
    testPushError: "Failed to send test push",
    deleteUserError: "Failed to delete user",
    createUserError: "Failed to create member",
  },
} as const;

export type Translations = (typeof translations)["zh-Hant"] | (typeof translations)["en"];

interface I18nContextValue {
  lang: Language;
  setLang: (lang: Language) => void;
  toggleLang: () => void;
  t: Translations;
  weekdays: readonly string[];
  locale: string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(() => {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === "en" || saved === "zh-Hant") {
      return saved;
    }
    return "zh-Hant";
  });

  useEffect(() => {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    document.documentElement.lang = lang;
    document.title = translations[lang].pageTitle;
  }, [lang]);

  const value = useMemo<I18nContextValue>(() => {
    const weekdays =
      lang === "zh-Hant"
        ? (["日", "一", "二", "三", "四", "五", "六"] as const)
        : (["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const);
    return {
      lang,
      setLang: setLangState,
      toggleLang: () => setLangState((prev) => (prev === "zh-Hant" ? "en" : "zh-Hant")),
      t: translations[lang],
      weekdays,
      locale: lang === "zh-Hant" ? "zh-TW" : "en-US",
    };
  }, [lang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n must be used within a LanguageProvider");
  }
  return ctx;
}
