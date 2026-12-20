const baseline = {
  price: 49000, channelRate: .20, paymentRate: .03, supportMinutes: 30,
  hourlyCost: 25000, variableCost: 500, churn: .05, acquisitionCost: 50000,
  fixedCost: 950000,
};

function calculate(input, teams) {
  const m = { ...baseline, ...input };
  const support = m.supportMinutes / 60 * m.hourlyCost;
  const contribution = m.price * (1 - m.channelRate - m.paymentRate)
    - support - m.variableCost - m.churn * m.acquisitionCost;
  return { teams, contribution, breakEven: contribution > 0 ? Math.ceil(m.fixedCost / contribution) : null,
    monthly: contribution * teams - m.fixedCost };
}

console.log(JSON.stringify({
  baseline: [15, 40, 43, 70].map(n => calculate({}, n)),
  lowerPrice: calculate({ price: 29000 }, 40),
  higherSupport: calculate({ supportMinutes: 60 }, 40),
  lowerChurn: calculate({ churn: .02 }, 40),
}, null, 2));
