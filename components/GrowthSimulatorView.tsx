import React, { useState, useEffect } from 'react';
import { CompoundMilestone } from '../types';
import { fetchGrowthSimulation } from '../services/geminiService';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip } from 'recharts';

interface GrowthSimulatorViewProps {
  onDeployToArbitrage: () => void;
}

const RATE_PRESETS = [
  { rate: 5, label: '5% · Treasury / Conservative' },
  { rate: 8, label: '8% · Balanced Index' },
  { rate: 10, label: '10% · Historical Equity Avg' },
  { rate: 12, label: '12% · Growth Tilt' },
];

const HORIZON_OPTIONS = [12, 24, 36];

export const GrowthSimulatorView: React.FC<GrowthSimulatorViewProps> = ({ onDeployToArbitrage }) => {
  const [initialCapital, setInitialCapital] = useState<number>(500);
  const [monthlyContribution, setMonthlyContribution] = useState<number>(100);
  const [annualRatePct, setAnnualRatePct] = useState<number>(9);
  const [timeframeMonths, setTimeframeMonths] = useState<number>(24);
  const [simulationData, setSimulationData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const runSim = async (init: number, monthAdd: number, rate: number, months: number) => {
    setIsLoading(true);
    try {
      const res = await fetchGrowthSimulation(init, monthAdd, rate, months);
      setSimulationData(res);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void runSim(initialCapital, monthlyContribution, annualRatePct, timeframeMonths);
  }, []);

  const handleRecalculate = (e: React.FormEvent) => {
    e.preventDefault();
    void runSim(initialCapital, monthlyContribution, annualRatePct, timeframeMonths);
  };

  const milestones: CompoundMilestone[] = simulationData?.milestones || [];
  const finalValue = simulationData?.config?.finalPortfolioValue ?? initialCapital;
  const totalContributed = simulationData?.config?.totalContributed ?? initialCapital;
  const totalGrowthEarned = simulationData?.config?.totalGrowthEarned ?? 0;

  const chartData = milestones.map((m) => ({
    name: `Mo ${m.month}`,
    capital: m.endingCapital,
    gainPct: m.monthlyArbitrageGainPct,
  }));

  return (
    <div className="space-y-6 pb-12">
      {/* Top Banner */}
      <div className="bg-white border border-slate-200 p-5 sm:p-6 rounded-2xl flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="text-[11px] font-mono uppercase tracking-wider font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
              Hypothetical Compounding Tool
            </span>
            <span className="text-[11px] font-mono text-slate-500">
              Built for $100 to $50,000+ everyday budgets
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Personal Savings &amp; Compounding Simulator
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-3xl">
            Model how starting with <span className="font-semibold text-slate-900">$100 or any budget</span> and adding steady monthly deposits compounds over 1 to 3 years at realistic market return assumptions.
          </p>
        </div>

        <button
          type="button"
          onClick={onDeployToArbitrage}
          className="px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs transition-colors w-full md:w-auto whitespace-nowrap shrink-0"
        >
          Browse Live Market Ideas &rarr;
        </button>
      </div>

      {/* 4 Outcome Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 p-5 rounded-xl">
          <div className="text-[11px] text-slate-500 font-mono uppercase font-semibold">Starting Budget</div>
          <div className="text-2xl font-mono font-bold text-slate-900 tracking-tight mt-1 tabular-nums">
            ${initialCapital.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 mt-1">Start small or scale anytime</div>
        </div>

        <div className="bg-white border border-slate-200 p-5 rounded-xl">
          <div className="text-[11px] text-slate-500 font-mono uppercase font-semibold">Total Contributed</div>
          <div className="text-2xl font-mono font-bold text-slate-900 tracking-tight mt-1 tabular-nums">
            ${totalContributed.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 mt-1">Initial + {timeframeMonths} monthly deposits</div>
        </div>

        <div className="bg-white border border-slate-200 p-5 rounded-xl">
          <div className="text-[11px] text-emerald-700 font-mono uppercase font-semibold">Compounding Growth</div>
          <div className="text-2xl font-mono font-bold text-emerald-600 tracking-tight mt-1 tabular-nums">
            +${totalGrowthEarned.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 mt-1">At {annualRatePct}% illustrative annual rate</div>
        </div>

        <div className="bg-white border border-slate-200 p-5 rounded-xl">
          <div className="text-[11px] text-blue-600 font-mono uppercase font-semibold">Projected Balance</div>
          <div className="text-2xl font-mono font-bold text-blue-600 tracking-tight mt-1 tabular-nums">
            ${finalValue.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 mt-1">After {timeframeMonths} months (hypothetical)</div>
        </div>
      </div>

      {/* Interactive Calculator & Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 min-w-0">
          <div className="bg-white border border-slate-200 p-5 rounded-xl">
            <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-4">
              Your Numbers
            </h3>

            <form onSubmit={handleRecalculate} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Starting Amount ($)
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {[100, 500, 1000, 5000].map((val) => (
                    <button
                      type="button"
                      key={val}
                      onClick={() => setInitialCapital(val)}
                      className={`py-1.5 rounded-lg text-xs font-mono font-semibold border ${
                        initialCapital === val
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      ${val >= 1000 ? `${val / 1000}k` : val}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={25}
                  value={initialCapital}
                  onChange={(e) => setInitialCapital(Number(e.target.value))}
                  className="w-full bg-white border border-slate-200 text-xs font-mono text-slate-900 rounded-lg p-2.5 mt-2 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Monthly Deposit ($)
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {[0, 50, 100, 250].map((val) => (
                    <button
                      type="button"
                      key={val}
                      onClick={() => setMonthlyContribution(val)}
                      className={`py-1.5 rounded-lg text-xs font-mono font-semibold border ${
                        monthlyContribution === val
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      ${val}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={0}
                  value={monthlyContribution}
                  onChange={(e) => setMonthlyContribution(Number(e.target.value))}
                  className="w-full bg-white border border-slate-200 text-xs font-mono text-slate-900 rounded-lg p-2.5 mt-2 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Illustrative Annual Return ({annualRatePct}%)
                </label>
                <select
                  value={annualRatePct}
                  onChange={(e) => setAnnualRatePct(Number(e.target.value))}
                  className="w-full bg-white border border-slate-200 text-xs font-medium text-slate-800 rounded-lg p-2.5 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {RATE_PRESETS.map((p) => (
                    <option key={p.rate} value={p.rate}>
                      {p.label}
                    </option>
                  ))}
                  <option value={9}>9% · Moderate Blend</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Timeframe
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {HORIZON_OPTIONS.map((m) => (
                    <button
                      type="button"
                      key={m}
                      onClick={() => setTimeframeMonths(m)}
                      className={`py-1.5 rounded-lg text-xs font-mono font-semibold border ${
                        timeframeMonths === m
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {m} mo
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs text-slate-600 space-y-1">
                <div className="font-semibold text-slate-900">Important note:</div>
                <p>
                  This calculator illustrates hypothetical compounding math at a constant annual rate. Real markets fluctuate and can lose money; returns are never guaranteed.
                </p>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs transition-colors disabled:opacity-50"
              >
                {isLoading ? 'Calculating…' : 'Update Projection'}
              </button>
            </form>
          </div>
        </div>

        <div className="lg:col-span-8 min-w-0">
          <div className="bg-white border border-slate-200 p-5 rounded-xl h-full">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {timeframeMonths}-Month Illustrative Growth Curve
                </h3>
                <span className="text-xs text-slate-500">
                  Shows combined effect of starting budget, monthly deposits, and {annualRatePct}% annual compounding
                </span>
              </div>
              <span className="text-xs font-mono font-semibold text-slate-600 bg-slate-100 px-2.5 py-1 rounded border border-slate-200 self-start sm:self-auto shrink-0">
                Hypothetical Illustration
              </span>
            </div>

            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="growthGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563eb" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#2563eb" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="name" stroke="#94a3b8" tick={{ fill: '#64748b', fontSize: 11 }} />
                  <YAxis stroke="#94a3b8" tick={{ fill: '#64748b', fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#e2e8f0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(val: any) => [`$${Number(val).toLocaleString()}`, 'Projected Balance']}
                  />
                  <Area
                    type="monotone"
                    dataKey="capital"
                    stroke="#2563eb"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#growthGradient)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* Month-by-Month Schedule */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 bg-slate-50 border-b border-slate-200 flex justify-between items-center">
          <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider font-mono">
            Month-by-Month Schedule
          </h3>
          <span className="text-xs text-slate-500 font-mono">Illustrative Model ({annualRatePct}%/yr)</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-slate-50 text-slate-500 text-[10px] border-b border-slate-200">
              <tr>
                <th className="p-3">MONTH</th>
                <th className="p-3 text-right">STARTING ($)</th>
                <th className="p-3 text-right">MONTHLY RATE</th>
                <th className="p-3 text-right">DEPOSIT ($)</th>
                <th className="p-3 text-right">ENDING BALANCE ($)</th>
                <th className="p-3">ASSUMPTION</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {milestones.map((m) => (
                <tr key={m.month} className="hover:bg-slate-50/70 transition-colors">
                  <td className="p-3 font-bold text-slate-900">Month {m.month}</td>
                  <td className="p-3 text-right text-slate-600 tabular-nums">${m.startingCapital.toFixed(2)}</td>
                  <td className="p-3 text-right text-emerald-600 font-semibold tabular-nums">
                    +{m.monthlyArbitrageGainPct}%
                  </td>
                  <td className="p-3 text-right text-slate-500 tabular-nums">+${m.monthlyAddition.toFixed(2)}</td>
                  <td className="p-3 text-right font-bold text-blue-600 tabular-nums">
                    ${m.endingCapital.toFixed(2)}
                  </td>
                  <td className="p-3 text-slate-500 text-[11px] truncate max-w-[240px]">
                    {m.riskGuardrailsActive}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
