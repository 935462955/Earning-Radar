export const state = {
  ranking: null,
  rankingSort: {
    key: "filingDate",
    direction: "desc"
  },
  calendar: null,
  selectedDate: null,
  companyProfiles: {},
  profileRequests: new Set(),
  businessTranslations: {},
  translationRequests: new Set(),
  expandedBusinessDescriptions: new Set(),
  financialCharts: [],
  financialPayload: null,
  financialAiAnalysis: null,
  focusAutoSearchTimer: null,
  focusAutoSearchValue: "",
  rankingRequestId: 0,
  rankingEventSource: null,
  rankingProgressLog: [],
  researchAnalysis: null,
  researchJob: null
};
