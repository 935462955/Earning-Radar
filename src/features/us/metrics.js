const METRICS = {
  revenue: {
    label: "Revenue",
    unit: "USD",
    concepts: [
      "RevenueFromContractWithCustomerExcludingAssessedTax",
      "Revenues",
      "SalesRevenueNet",
      "SalesRevenueGoodsNet",
      "SalesRevenueServicesNet"
    ]
  },
  netIncome: {
    label: "Net income attributable to parent",
    unit: "USD",
    concepts: ["NetIncomeLoss", "ProfitLoss"]
  },
  grossProfit: {
    label: "Gross profit",
    unit: "USD",
    concepts: ["GrossProfit"]
  },
  operatingIncome: {
    label: "Operating income",
    unit: "USD",
    concepts: ["OperatingIncomeLoss"]
  },
  operatingCashFlow: {
    label: "Operating cash flow",
    unit: "USD",
    concepts: [
      "NetCashProvidedByUsedInOperatingActivities",
      "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"
    ]
  },
  epsDiluted: {
    label: "Diluted EPS",
    unit: "USD/shares",
    concepts: ["EarningsPerShareDiluted"]
  }
};

module.exports = {
  METRICS
};
