import { relations } from 'drizzle-orm';
import {
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull().default('Trader'),
  plan: text('plan').notNull().default('beginner'),
  startingBudget: doublePrecision('starting_budget').notNull().default(1000),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const paperPortfolios = pgTable('paper_portfolios', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  startingBudget: doublePrecision('starting_budget').notNull().default(1000),
  cashBalance: doublePrecision('cash_balance').notNull().default(1000),
  linkedBroker: text('linked_broker').notNull().default('Paper Practice Account'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const paperPositions = pgTable('paper_positions', {
  id: serial('id').primaryKey(),
  portfolioId: integer('portfolio_id')
    .references(() => paperPortfolios.id, { onDelete: 'cascade' })
    .notNull(),
  positionKey: text('position_key').notNull(),
  ticker: text('ticker').notNull(),
  name: text('name').notNull(),
  action: text('action').notNull().default('BUY'),
  shares: doublePrecision('shares').notNull(),
  avgEntryPrice: doublePrecision('avg_entry_price').notNull(),
  currentPrice: doublePrecision('current_price').notNull(),
  dayChangePct: doublePrecision('day_change_pct'),
  sparkline: jsonb('sparkline').$type<number[]>(),
  openedAt: text('opened_at').notNull(),
});

export const closedPaperTrades = pgTable('closed_paper_trades', {
  id: serial('id').primaryKey(),
  portfolioId: integer('portfolio_id')
    .references(() => paperPortfolios.id, { onDelete: 'cascade' })
    .notNull(),
  tradeKey: text('trade_key').notNull(),
  ticker: text('ticker').notNull(),
  name: text('name').notNull(),
  action: text('action').notNull().default('BUY'),
  shares: doublePrecision('shares').notNull(),
  entryPrice: doublePrecision('entry_price').notNull(),
  exitPrice: doublePrecision('exit_price').notNull(),
  realizedPnL: doublePrecision('realized_pnl').notNull(),
  realizedPnLPct: doublePrecision('realized_pnl_pct').notNull(),
  closedAt: text('closed_at').notNull(),
});

export const researchThreads = pgTable(
  'research_threads',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    threadKey: text('thread_key').notNull(),
    title: text('title').notNull(),
    turns: jsonb('turns').$type<any[]>().notNull().default([]),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('research_threads_user_thread_idx').on(table.userId, table.threadKey)]
);

export const usersRelations = relations(users, ({ one, many }) => ({
  portfolio: one(paperPortfolios, {
    fields: [users.id],
    references: [paperPortfolios.userId],
  }),
  researchThreads: many(researchThreads),
}));

export const paperPortfoliosRelations = relations(paperPortfolios, ({ one, many }) => ({
  owner: one(users, {
    fields: [paperPortfolios.userId],
    references: [users.id],
  }),
  positions: many(paperPositions),
  closedTrades: many(closedPaperTrades),
}));

export const paperPositionsRelations = relations(paperPositions, ({ one }) => ({
  portfolio: one(paperPortfolios, {
    fields: [paperPositions.portfolioId],
    references: [paperPortfolios.id],
  }),
}));

export const closedPaperTradesRelations = relations(closedPaperTrades, ({ one }) => ({
  portfolio: one(paperPortfolios, {
    fields: [closedPaperTrades.portfolioId],
    references: [paperPortfolios.id],
  }),
}));

export const researchThreadsRelations = relations(researchThreads, ({ one }) => ({
  owner: one(users, {
    fields: [researchThreads.userId],
    references: [users.id],
  }),
}));
