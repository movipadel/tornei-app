// 04B.4D: admission deadlines are distinct from bounded cleanup.
export const budgets = Object.freeze({ acquire: 2000, db: 3000, statement: 2500,
    lock: 1000, transaction: 5000, idleTransaction: 5000, cleanup: 2000,
    body: 5000, httpWork: 23000, http: 25000, browser: 30000 });
