import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type Language = 'zh-Hant' | 'en';

const LANG_STORAGE_KEY = 'home_tools_language';

const translations = {
  'zh-Hant': {
    // App shell
    appTitle: '家庭小工具',
    pageTitle: '家庭小工具 — 洗衣與洗碗',
    loadingApp: '載入中...',
    retry: '重試',
    connectError: '無法連線到伺服器',
    navLaundry: '洗衣',
    navDishes: '洗碗',
    navHistory: '紀錄',
    navSettings: '設定',
    navSettingsFull: '設定',
    debugModeLabel: 'Debug 模式',
    debugModeOn: '已開啟',
    debugModeOff: '已關閉',

    // Onboarding when no users exist
    welcomeTitle: '歡迎使用家庭小工具',
    welcomeDesc: '請先新增第一位家庭成員，即可開始記錄洗衣與洗碗排班。',
    addFirstMemberPlaceholder: '例如：媽媽、爸爸、小明',
    addMemberBtn: '新增',

    // Laundry
    laundryPriorityTitle: '洗衣優先順序（越久沒洗優先權越高）',
    reminderAnchor: '提醒基準：00:00',
    neverWashedHighest: '尚未洗過（最高優先）',
    neverWashed: '尚未洗過',
    lastWashPrefix: '上次：',
    prevMonth: '上個月',
    nextMonth: '下個月',
    today: '今天',
    earliestBookable: (days: number) =>
      days <= 0 ? '最快可預約 (今天)' : `最快可預約 (${days}天後)`,
    open: '空閒',
    scheduled: '已預約',
    washed: '已洗完',
    waitingMore: (n: number) => `+${n} 人候補`,
    refreshingCalendar: '更新月曆中...',
    selectedDate: '已選日期',
    shouldWashLabel: '應該由誰洗',
    wantToWashListLabel: '想洗的人',
    hasWashedLabel: '已洗完',
    noOneYet: '這天尚未有人預約',
    priorityWinnerHint: '優先',
    wantToWashTitle: '想洗衫（點名字預約 / 取消）',
    wantToWashBtn: '想洗衫',
    requestedTapCancel: '已預約',
    markWashedTitle: '已洗完（點名字標記完成）',
    markWashedBtn: '已洗完',
    markWinnerWashedBtn: (name: string) => `${name} 已洗完`,
    someoneElseWashed: '其他人洗了？',
    washedByLabel: (name: string) => `已由 ${name} 洗完`,
    undoWashed: '取消已洗標記',
    undoShort: '撤銷',
    toastMarkedWashed: (name: string, date: string) => `已標記 ${name} 於 ${date} 洗完`,
    toastRequested: (name: string, date: string) => `已為 ${name} 預約 ${date}`,
    toastCancelled: (name: string, date: string) => `已取消 ${name} 的 ${date} 預約`,
    toastUndone: (date: string) => `已取消 ${date} 的已洗標記`,
    restDayWarningTitle: '間隔不足 1 天休息日',
    restDayWarningConfirm: (date: string, adjacentDates: string) =>
      `相鄰日期（${adjacentDates}）已有洗衣紀錄或預約，確定仍要預約 ${date} 嗎？`,
    confirmBookAnywayBtn: '仍要預約',
    recentLaundryHistory: '最近洗衣紀錄',
    noCompletedWashes: '尚未有已完成的洗衣紀錄。',
    loadingHistory: '載入紀錄中...',
    loadHistoryError: '無法載入紀錄',
    debugToggleTitle: '計算方式說明 (Debug)',
    debugRulesTitle: '怎麼決定誰先洗衫？',
    debugRule1: '1. 還沒洗過衫的人最優先。',
    debugRule2: '2. 越久沒洗衫的人越優先。',
    debugRule3: '3. 如果一樣久，先預約的人優先。',
    debugRule4: '4. 標記已洗後，後面相鄰的預約會自動往後順延（中間至少隔 1 天）並發通知。',
    debugSelectedCalcTitle: (date: string) => `${date} 的排序詳情`,
    debugNoCandidates: '這天目前沒有任何預約或已洗紀錄。',
    debugPrevWash: '上次洗衫',
    debugDaysSince: '隔了幾天',
    debugRequestedAt: '預約時間',
    debugResult: '結果',
    debugNeverInfinity: '還沒洗過（最優先）',
    debugDaysUnit: (d: number) => `${d} 天`,
    debugAllUsersLastWash: '大家上次洗衫日期',
    debugStatusAssigned: '由他先洗',
    debugStatusWaitlisted: (rank: number) => `排第 ${rank}`,
    debugStatusWashed: '已洗完',
    noUsersHint: '尚未有家庭成員，請先到「設定」新增成員。',
    goToSettings: '前往設定',
    loadLaundryError: '無法載入洗衣排程',
    actionFailed: '操作失敗',

    // Dishes
    lunchDishes: '午餐洗碗',
    dinnerDishes: '晚餐洗碗',
    lunch: '午餐',
    dinner: '晚餐',
    lunchShort: '午',
    dinnerShort: '晚',
    dishCalendarTitle: '洗碗紀錄月曆',
    noRecordOnDate: '這天尚未有洗碗紀錄',
    all: '全部',
    nextDishwasher: '今日負責洗碗',
    washedTodayTitle: '今日已洗完',
    countLabel: (n: number) => `次數：${n}`,
    lastLabel: (date: string) => `上次：${date}`,
    noActiveMembers: (meal: string) => `目前沒有成員參加${meal}輪班，請到設定開啟。`,
    quickTapWhoWashed: (meal: string) => `誰洗了今天${meal}？（點選標記 / 再點取消）`,
    tapToLog: '點此標記',
    washedTapToUndo: '已洗完（點此取消）',
    markDishWinnerBtn: (name: string) => `${name} 洗完了`,
    undoDishToday: '取消已洗標記',
    dishToastLogged: (name: string, date: string, meal: string) =>
      `已記錄 ${name} 洗完 ${date} ${meal}`,
    dishToastUndone: (date: string, meal: string) => `已取消 ${date} ${meal} 紀錄`,
    todayLogged: '今日已記：',
    rotationStandings: '輪班順序（次數少 → 最久沒洗）',
    activeCount: (n: number) => `${n} 人輪班`,
    noParticipants: '尚未有成員參加。',
    nextBadge: '下一位',
    lastMealWash: (meal: string, date: string, days: number | null) =>
      days !== null ? `上次${meal}：${date}（${days} 天前）` : `上次${meal}：${date}`,
    neverWashedMeal: (meal: string) => `尚未洗過${meal}`,
    washesUnit: '次',
    adjLabel: (actual: number, offset: number) => `${actual} + ${offset} 調整`,
    loadingDishes: '載入洗碗輪班中...',
    noDataAvailable: '目前沒有資料。',
    logDishWashTitle: '補記洗碗紀錄',
    logDishWashDesc: '為自己或其他家人補記任一天的午餐或晚餐洗碗。',
    whoWashed: '誰洗的？',
    dateLabel: '日期',
    mealLabel: '餐別',
    noteOptional: '備註（選填）',
    notePlaceholder: '例如：家庭聚餐',
    saveDishWash: '儲存洗碗紀錄',
    recentDishHistory: '最近洗碗紀錄',
    noDishLogs: '尚未有洗碗紀錄。',
    deleteLogTitle: '刪除紀錄',
    deletePastDishTitle: '刪除過往洗碗紀錄',
    deletePastDishConfirm: (date: string, meal: string, name: string) =>
      `確定要刪除 ${date} ${meal}（${name}）的過往洗碗紀錄嗎？這會影響洗碗輪班計算。`,
    loadDishesError: '無法載入洗碗資料',
    logDishError: '無法記錄洗碗',
    deleteLogError: '無法刪除紀錄',
    dishDebugTitle: '洗碗計算說明 (Debug)',
    dishDebugRulesTitle: '怎麼決定今天輪到誰洗碗？',
    dishDebugRule1: '1. 午餐和晚餐分開算。',
    dishDebugRule2: '2. 洗得最少次的人先洗（新加入的人會自動補齊次數，不會一直連續洗）。',
    dishDebugRule3: '3. 次數一樣時，最久沒洗這一餐的人先洗。',
    dishDebugEffective: '計算次數',
    dishDebugBreakdown: (actual: number, offset: number) =>
      offset > 0 ? `實際 ${actual} 次 + 補齊 ${offset} 次` : `實際 ${actual} 次`,
    dishDebugLastWash: '上次洗這餐',
    dishDebugSelectedBadge: '今日負責',
    dishDebugReasonLowest: (name: string, count: number) =>
      `輪到 ${name}：洗得最少（${count} 次）`,
    dishDebugReasonTieNever: (name: string, count: number) =>
      `輪到 ${name}：同為 ${count} 次，而且還沒洗過這餐`,
    dishDebugReasonTieOldest: (name: string, count: number, date: string) =>
      `輪到 ${name}：同為 ${count} 次，最久沒洗（上次 ${date}）`,

    // Settings
    languageTitle: '介面語言',
    languageDesc: '切換應用程式顯示語言（預設為繁體中文）',
    langZhHant: '繁體中文',
    langEn: 'English',
    ntfyInfoTitle: 'ntfy 推播與排程資訊',
    ntfyServerUrl: 'ntfy 伺服器網址',
    serverTimezone: '伺服器時區',
    washingDateAnchor: '預設洗衣提醒',
    localMidnight: '當天 07:00（未標記已洗可再次提醒）',
    loadingEllipsis: '載入中...',
    addFamilyMemberTitle: '新增家庭成員',
    nameLabel: '名稱',
    namePlaceholder: '例如：小明',
    ntfyTopicLabel: 'ntfy 主題（在 ntfy App 訂閱）',
    ntfyTopicShort: 'ntfy 主題',
    ntfyTopicPlaceholder: '例如：home-laundry-ming',
    notifyLeadLabel: '00:00 前幾小時提醒',
    laundryReminderHours: '洗衣提醒時間（可設定事前或當天多次提醒）',
    reminderFollowupHint: '若當天尚未標記已洗完，會依設定的後續時間再次推播提醒。',
    reminderCountSummary: (n: number) => (n === 0 ? '未開啟提醒' : `已設定 ${n} 次提醒`),
    reminderDaySame: '當天',
    reminderDayBefore1: '前一天',
    reminderDayBeforeN: (n: number) => `前 ${n} 天`,
    addCustomHourBtn: '加入',
    joinLunchDishes: '參加午餐洗碗',
    joinDinnerDishes: '參加晚餐洗碗',
    addMemberSubmit: '新增成員',
    newMemberOffsetHint: '新成員加入現有洗碗輪班時，會自動對齊目前最低次數，避免剛加入就連續洗碗。',
    save: '儲存',
    saved: '已儲存',
    test: '測試',
    sending: '發送中...',
    reminderPresets: '快速預設：',
    presetAtMidnight: '00:00 準時',
    presetHoursBefore: (h: number) => `前 ${h} 小時`,
    preset1Day: '前 1 天 (24h)',
    preset2Days: '前 2 天 (48h)',
    deleteMemberTitle: '刪除成員',
    deleteMemberConfirm: (name: string) => `確定要刪除「${name}」以及其所有洗衣與洗碗紀錄嗎？`,
    cancelBtn: '取消',
    confirmDeleteBtn: '確認刪除',
    deletingBtn: '刪除中...',
    saveUserError: '無法儲存成員設定',
    testPushError: '無法發送測試推播',
    deleteUserError: '無法刪除成員',
    createUserError: '無法新增成員',
    backupTitle: '資料備份與還原 (Debug)',
    backupDesc: '匯出完整資料為 JSON 檔案，或從備份檔還原所有成員、洗衣與洗碗紀錄。',
    downloadBackupBtn: '下載備份檔 (.json)',
    downloadingBackupBtn: '匯出中...',
    restoreBackupBtn: '從備份檔還原',
    restoringBackupBtn: '還原中...',
    restoreModalTitle: '確認還原備份？',
    restoreModalConfirm: (users: number, laundry: number, dishes: number) =>
      `此備份包含 ${users} 位成員、${laundry} 筆洗衣紀錄、${dishes} 筆洗碗紀錄。還原將會覆蓋目前所有資料，確定要繼續嗎？`,
    confirmRestoreBtn: '確認還原',
    backupExportSuccess: '備份檔已下載。',
    backupRestoreSuccess: (users: number, laundry: number, dishes: number) =>
      `已成功還原 ${users} 位成員、${laundry} 筆洗衣紀錄與 ${dishes} 筆洗碗紀錄。`,
    backupInvalidFile: '備份檔格式無效，請選擇正確的 JSON 備份檔。',
    backupError: '備份或還原失敗',
  },
  en: {
    // App shell
    appTitle: 'Home Tools',
    pageTitle: 'Home Tools — Laundry & Dishes',
    loadingApp: 'Loading Home Tools...',
    retry: 'Retry',
    connectError: 'Failed to connect to server',
    navLaundry: 'Laundry',
    navDishes: 'Dishes',
    navHistory: 'History',
    navSettings: 'Settings',
    navSettingsFull: 'Settings',
    debugModeLabel: 'Debug Mode',
    debugModeOn: 'ON',
    debugModeOff: 'OFF',

    // Onboarding when no users exist
    welcomeTitle: 'Welcome to Home Tools',
    welcomeDesc: 'Add your first family member below to start tracking laundry and dishes.',
    addFirstMemberPlaceholder: 'e.g. Mom, Dad, Anthony',
    addMemberBtn: 'Add',

    // Laundry
    laundryPriorityTitle: 'Laundry Priority (Longest Since Last Wash Wins)',
    reminderAnchor: 'Reminder anchor: 00:00',
    neverWashedHighest: 'Never washed (highest priority)',
    neverWashed: 'Never washed',
    lastWashPrefix: 'Last: ',
    prevMonth: 'Previous month',
    nextMonth: 'Next month',
    today: 'Today',
    earliestBookable: (days: number) =>
      days <= 0
        ? 'Earliest Open (Today)'
        : days === 1
          ? 'Earliest Open (in 1 day)'
          : `Earliest Open (in ${days} days)`,
    open: 'Open',
    scheduled: 'Scheduled',
    washed: 'Washed',
    waitingMore: (n: number) => `+${n} waiting`,
    refreshingCalendar: 'Refreshing calendar...',
    selectedDate: 'Selected Date',
    shouldWashLabel: 'Should Wash',
    wantToWashListLabel: 'Want to Wash',
    hasWashedLabel: 'Washed By',
    noOneYet: 'No one requested this date yet',
    priorityWinnerHint: 'Priority',
    wantToWashTitle: 'Want to Wash (Tap Name to Request / Cancel)',
    wantToWashBtn: 'Want to Wash',
    requestedTapCancel: 'Requested (Tap to Cancel)',
    markWashedTitle: 'Mark as Washed (Tap Name When Done)',
    markWashedBtn: 'Washed',
    markWinnerWashedBtn: (name: string) => `Mark Washed by ${name}`,
    someoneElseWashed: 'Someone else washed?',
    washedByLabel: (name: string) => `Washed by ${name}`,
    undoWashed: 'Undo Washed Status',
    undoShort: 'Undo',
    toastMarkedWashed: (name: string, date: string) => `Marked ${date} washed by ${name}`,
    toastRequested: (name: string, date: string) => `Requested ${date} for ${name}`,
    toastCancelled: (name: string, date: string) => `Cancelled ${name}'s request for ${date}`,
    toastUndone: (date: string) => `Undid washed status for ${date}`,
    restDayWarningTitle: 'Less Than 1 Rest Day',
    restDayWarningConfirm: (date: string, adjacentDates: string) =>
      `Adjacent date (${adjacentDates}) already has a wash or booking. Still book ${date}?`,
    confirmBookAnywayBtn: 'Book Anyway',
    recentLaundryHistory: 'Recent Laundry History',
    noCompletedWashes: 'No completed washes logged yet.',
    loadingHistory: 'Loading history...',
    loadHistoryError: 'Failed to load history',
    debugToggleTitle: 'How It Works (Debug)',
    debugRulesTitle: 'How we pick who washes first',
    debugRule1: '1. Anyone who has never washed goes first.',
    debugRule2: '2. Whoever waited the longest since their last wash goes first.',
    debugRule3: '3. If tied, whoever booked earlier goes first.',
    debugRule4: '4. Once someone marks washed, nearby upcoming bookings shift forward to keep 1 rest day in between and send a notice.',
    debugSelectedCalcTitle: (date: string) => `Order for ${date}`,
    debugNoCandidates: 'No bookings or washes on this date yet.',
    debugPrevWash: 'Last wash',
    debugDaysSince: 'Days ago',
    debugRequestedAt: 'Booked at',
    debugResult: 'Result',
    debugNeverInfinity: 'Never washed (top priority)',
    debugDaysUnit: (d: number) => `${d}d`,
    debugAllUsersLastWash: 'Everyone\'s last wash date',
    debugStatusAssigned: 'First in line',
    debugStatusWaitlisted: (rank: number) => `#${rank} in line`,
    debugStatusWashed: 'Washed',
    noUsersHint: 'No family members yet. Add members in Settings first.',
    goToSettings: 'Go to Settings',
    loadLaundryError: 'Failed to load laundry schedule',
    actionFailed: 'Action failed',

    // Dishes
    lunchDishes: 'Lunch Dishes',
    dinnerDishes: 'Dinner Dishes',
    lunch: 'Lunch',
    dinner: 'Dinner',
    lunchShort: 'L',
    dinnerShort: 'D',
    dishCalendarTitle: 'Dishwashing Calendar',
    noRecordOnDate: 'No dish wash logged on this date',
    all: 'All',
    nextDishwasher: "Today's Dishwasher",
    washedTodayTitle: 'Washed Today',
    countLabel: (n: number) => `Count: ${n}`,
    lastLabel: (date: string) => `Last: ${date}`,
    noActiveMembers: (meal: string) => `No active members in ${meal} rotation yet. Enable in Settings.`,
    quickTapWhoWashed: (meal: string) => `Who washed today's ${meal}? (Tap to mark / undo)`,
    tapToLog: 'Tap to mark',
    washedTapToUndo: 'Washed (Tap to undo)',
    markDishWinnerBtn: (name: string) => `${name} Washed`,
    undoDishToday: 'Undo Washed',
    dishToastLogged: (name: string, date: string, meal: string) =>
      `Logged ${name} for ${date} ${meal}`,
    dishToastUndone: (date: string, meal: string) => `Removed ${date} ${meal} log`,
    todayLogged: 'Today logged:',
    rotationStandings: 'Rotation Standings (Lowest Count → Longest Idle)',
    activeCount: (n: number) => `${n} active`,
    noParticipants: 'No participants yet.',
    nextBadge: 'Next',
    lastMealWash: (meal: string, date: string, days: number | null) =>
      days !== null ? `Last ${meal}: ${date} (${days}d ago)` : `Last ${meal}: ${date}`,
    neverWashedMeal: (meal: string) => `Never washed ${meal}`,
    washesUnit: 'washes',
    adjLabel: (actual: number, offset: number) => `${actual} + ${offset} adj`,
    loadingDishes: 'Loading dishwashing rotation...',
    noDataAvailable: 'No data available.',
    logDishWashTitle: 'Log a Dish Wash',
    logDishWashDesc: 'Mark any date as Lunch or Dinner for any family member.',
    whoWashed: 'Who washed?',
    dateLabel: 'Date',
    mealLabel: 'Meal',
    noteOptional: 'Note (optional)',
    notePlaceholder: 'e.g. Big family dinner',
    saveDishWash: 'Save Dish Wash',
    recentDishHistory: 'Recent Dishwashing History',
    noDishLogs: 'No dish wash logs yet.',
    deleteLogTitle: 'Delete log',
    deletePastDishTitle: 'Delete Past Dish Record',
    deletePastDishConfirm: (date: string, meal: string, name: string) =>
      `Delete past ${meal} record for ${name} on ${date}? This will affect rotation counts.`,
    loadDishesError: 'Failed to load dishwashing data',
    logDishError: 'Failed to log dish wash',
    deleteLogError: 'Failed to delete log',
    dishDebugTitle: 'How Dishes Are Picked (Debug)',
    dishDebugRulesTitle: 'How we pick today\'s dishwasher',
    dishDebugRule1: '1. Lunch and dinner are counted separately.',
    dishDebugRule2: '2. Whoever washed the fewest times goes first (new members start at the group minimum so it stays fair).',
    dishDebugRule3: '3. If tied, whoever waited the longest since last washing this meal goes first.',
    dishDebugEffective: 'Total',
    dishDebugBreakdown: (actual: number, offset: number) =>
      offset > 0 ? `${actual} washed + ${offset} start adj` : `${actual} washed`,
    dishDebugLastWash: 'Last time',
    dishDebugSelectedBadge: 'Up Today',
    dishDebugReasonLowest: (name: string, count: number) =>
      `Picked ${name}: fewest washes (${count})`,
    dishDebugReasonTieNever: (name: string, count: number) =>
      `Picked ${name}: tied at ${count} and never washed this meal`,
    dishDebugReasonTieOldest: (name: string, count: number, date: string) =>
      `Picked ${name}: tied at ${count}, waited longest (last ${date})`,

    // Settings
    languageTitle: 'Language',
    languageDesc: 'Choose display language (Traditional Chinese by default)',
    langZhHant: '繁體中文',
    langEn: 'English',
    ntfyInfoTitle: 'ntfy Push & Schedule Info',
    ntfyServerUrl: 'ntfy Server URL',
    serverTimezone: 'Server Timezone',
    washingDateAnchor: 'Default Reminder',
    localMidnight: '07:00 on Washing Day (with follow-ups)',
    loadingEllipsis: 'Loading...',
    addFamilyMemberTitle: 'Add Family Member',
    nameLabel: 'Name',
    namePlaceholder: 'e.g. Alice',
    ntfyTopicLabel: 'ntfy Topic (subscribe in ntfy app)',
    ntfyTopicShort: 'ntfy Topic',
    ntfyTopicPlaceholder: 'e.g. home-laundry-alice',
    notifyLeadLabel: 'Notify Hours Before 00:00',
    laundryReminderHours: 'Laundry Reminders (Before or On Washing Day)',
    reminderFollowupHint: 'If not yet marked washed, later same-day reminders will push again automatically.',
    reminderCountSummary: (n: number) =>
      n === 0 ? 'No reminders' : n === 1 ? '1 reminder' : `${n} reminders`,
    reminderDaySame: 'Same Day',
    reminderDayBefore1: 'Day Before',
    reminderDayBeforeN: (n: number) => `${n}d Before`,
    addCustomHourBtn: 'Add',
    joinLunchDishes: 'Join Lunch Dishes',
    joinDinnerDishes: 'Join Dinner Dishes',
    addMemberSubmit: 'Add Member',
    newMemberOffsetHint:
      "New members joining an existing dish rotation automatically start at the current group minimum count so they aren't stuck washing consecutively.",
    save: 'Save',
    saved: 'Saved',
    test: 'Test',
    sending: 'Sending...',
    reminderPresets: 'Reminder presets:',
    presetAtMidnight: 'At 00:00',
    presetHoursBefore: (h: number) => `${h}h before`,
    preset1Day: '1 day (24h)',
    preset2Days: '2 days (48h)',
    deleteMemberTitle: 'Delete member',
    deleteMemberConfirm: (name: string) => `Delete "${name}" and all their laundry & dish logs?`,
    cancelBtn: 'Cancel',
    confirmDeleteBtn: 'Delete',
    deletingBtn: 'Deleting...',
    saveUserError: 'Failed to save user',
    testPushError: 'Failed to send test push',
    deleteUserError: 'Failed to delete user',
    createUserError: 'Failed to create member',
    backupTitle: 'Backup & Restore (Debug)',
    backupDesc: 'Export all family data as a JSON dump, or restore from a previous backup file.',
    downloadBackupBtn: 'Download Backup (.json)',
    downloadingBackupBtn: 'Exporting...',
    restoreBackupBtn: 'Restore from File',
    restoringBackupBtn: 'Restoring...',
    restoreModalTitle: 'Confirm Restore?',
    restoreModalConfirm: (users: number, laundry: number, dishes: number) =>
      `This backup contains ${users} members, ${laundry} laundry records, and ${dishes} dish logs. Restoring will overwrite all current data. Continue?`,
    confirmRestoreBtn: 'Confirm Restore',
    backupExportSuccess: 'Backup file downloaded.',
    backupRestoreSuccess: (users: number, laundry: number, dishes: number) =>
      `Restored ${users} members, ${laundry} laundry records, and ${dishes} dish logs.`,
    backupInvalidFile: 'Invalid backup file. Please choose a valid JSON backup.',
    backupError: 'Backup or restore failed',
  },
} as const;

export type Translations = (typeof translations)['zh-Hant'] | (typeof translations)['en'];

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
    if (saved === 'en' || saved === 'zh-Hant') {
      return saved;
    }
    return 'zh-Hant';
  });

  useEffect(() => {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    document.documentElement.lang = lang;
    document.title = translations[lang].pageTitle;
  }, [lang]);

  const value = useMemo<I18nContextValue>(() => {
    const weekdays =
      lang === 'zh-Hant' ? (['日', '一', '二', '三', '四', '五', '六'] as const) : (['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const);
    return {
      lang,
      setLang: setLangState,
      toggleLang: () => setLangState((prev) => (prev === 'zh-Hant' ? 'en' : 'zh-Hant')),
      t: translations[lang],
      weekdays,
      locale: lang === 'zh-Hant' ? 'zh-TW' : 'en-US',
    };
  }, [lang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within a LanguageProvider');
  }
  return ctx;
}
