import { getAdminDb } from '../server/firebaseAdmin.ts';

async function main() {
  const db = getAdminDb();
  const tasksSnap = await db.collection('tasks').get();
  const tasks = tasksSnap.docs.map(d => ({ id: d.id, ...d.data() })) as any[];

  console.log('=== Task by Task breakdown for 2026-09 ===');
  tasks.filter(t => !t.isDeleted).forEach(t => {
    let dp = 0;
    let bal = 0;
    let items = 0;

    const dpAmount = Number(t.downPayment ?? t.downPaymentAmount ?? 0);
    const isDpPaid = t.isDownPaymentPaid || (!t.downPaymentDate && dpAmount > 0 && t.contractDate);
    if (isDpPaid) {
      const dpDate = t.downPaymentDate || t.contractDate || t.createdAt || '';
      if (dpDate.startsWith('2026-09')) dp = dpAmount;
    }

    const balAmount = Number(t.balance ?? t.balanceAmount ?? 0);
    if (t.isBalancePaid) {
      const balDate = t.balanceDate || t.completedAt || t.contractDate || '';
      if (balDate.startsWith('2026-09')) bal = balAmount;
    }

    if (Array.isArray(t.itemizedFees)) {
      t.itemizedFees.forEach((item: any) => {
        if (item.isPaid || item.paidAt || item.date) {
          const itemDate = item.paidAt || item.date || t.contractDate || '';
          if (itemDate.startsWith('2026-09')) items += Number(item.amount || 0);
        }
      });
    }

    const total = dp + bal + items;
    if (total > 0 || (t.contractDate && t.contractDate.startsWith('2026-09'))) {
      console.log(`[${t.customerNameKor || t.customerName}] Total: ${total.toLocaleString()}원 (착수금: ${dp}, 잔금: ${bal}, 항목: ${items}) | isDpPaid: ${t.isDownPaymentPaid}, dpDate: "${t.downPaymentDate}", contractDate: "${t.contractDate}"`);
    }
  });

  process.exit(0);
}

main().catch(console.error);
