import {
  db, COL, firebaseConfig,
  $, esc, escQ, fmt, fmtAmt, fmt0, fmtDate, monthLabel, localDateStr, today,
  bars, toast, pill, showConfirm, closeMo, openMo,
  applyTheme, setThemeMode, setPalette, renderThemeGallery,
  installSession, installHeader, setCounter, setSyncStatus,
  currentUser, isLoggedIn,
  addRecord, updateRecord, deleteRecord, setRecord,
  ACT, logHistory,
  exportCSV, backupJSON, restoreJSON, readJSONFile,
  subscribeCollection, subscribeDocument, initPage,
  switchTab, installSidebarTabs
} from './app.js';

import { collection, doc, getDoc, setDoc } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

// ── PAGE STATE ──
let banks = [];
let reconciliations = [];
let investments = [];
let properties = [];
let loans = [];
let familyMembers = [];
let incomeData = { monthly: 0, ctc: 0 };
let householdExpenses = [];

// ── BOOTSTRAP ──
initPage({
  appName: 'Wealth Tracker',
  counters: [],
  onReady: () => {
    installSidebarTabs();
    hydrateUI();
  }
});

function hydrateUI() {
  loadMembers();
  loadIncome();
  loadBanks();
  loadInvestments();
  loadProperties();
  loadLoans();
}

// ── FAMILY MEMBERS ──
function loadMembers() {
  subscribeCollection('wealth_members', rows => {
    familyMembers = rows; // No hardcoded default anymore
    
    const viewFilter = $('dash-view-filter');
    if (viewFilter) {
      const currentVal = viewFilter.value;
      viewFilter.innerHTML = '<option value="all">👨‍👩‍👧‍👦 Total Family Wealth</option>' + 
        familyMembers.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
      
      // If the previously selected member was deleted, reset to 'all'
      if (currentVal && (currentVal === 'all' || familyMembers.some(m => m.id === currentVal))) {
        viewFilter.value = currentVal;
      } else {
        viewFilter.value = 'all';
      }
    }

    ['bank-owner', 'inv-owner', 'prop-owner', 'loan-owner'].forEach(id => {
      const el = $(id);
      if (el) {
        if (familyMembers.length === 0) {
          el.innerHTML = '<option value="">— Add a member in Settings first —</option>';
        } else {
          el.innerHTML = familyMembers.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
        }
      }
    });
    
    renderMembers();
  });
}

window.saveMember = async function() {
  const name = $('mem-name').value.trim();
  if (!name) { toast('Enter member name', 'error'); return; }
  await addRecord('wealth_members', { name }, { pillMsg: 'Member Added', pillIcon: '👤' });
  $('mem-name').value = '';
};

function renderMembers() {
  const el = $('members-list');
  if (!el) return;
  
  if (familyMembers.length === 0) {
    el.innerHTML = '<div class="hint">No members added yet. Add your first member above.</div>';
    return;
  }

  el.innerHTML = familyMembers.map(m => {
    return `<div class="cb" style="padding:6px 10px; font-size:.85rem; background:var(--sec); display:flex; align-items:center; gap:8px;">
      ${esc(m.name)}
      <div style="display:flex; gap:4px;">
        <button class="btn bo bxs" style="padding:2px 6px;" onclick="editMember('${m.id}', '${escQ(m.name)}')" type="button">✏️</button>
        <button class="btn bd bxs" style="padding:2px 6px;" onclick="deleteMember('${m.id}')" type="button">🗑️</button>
      </div>
    </div>`;
  }).join('');
}

window.editMember = async function(id, currentName) {
  showConfirm(
    '✏️ Edit Family Member',
    `<div class="fg2" style="margin-top:10px">
       <label>Member Name</label>
       <input type="text" id="edit-mem-name" class="fc2" value="${esc(currentName)}" maxlength="50"/>
     </div>`,
    'Save Changes',
    async () => {
      const newName = $('edit-mem-name').value.trim();
      if (!newName) { toast('Name cannot be empty', 'error'); return; }
      if (newName === currentName) return;

      await updateRecord('wealth_members', id, { name: newName }, {
        pillMsg: 'Member Updated', pillIcon: '✏️'
      });
    },
    'bp'
  );
  setTimeout(() => $('edit-mem-name')?.focus(), 150);
};

window.deleteMember = async function(id) {
  showConfirm(
    '🗑️ Delete Family Member',
    `<div class="ibx warnb">Are you sure you want to remove this member?<br><br>Any bank accounts or assets assigned to them will still remain, but they will show as "Unknown Owner".</div>`,
    'Delete Member',
    async () => {
      await deleteRecord('wealth_members', id, {
        pillMsg: 'Member Removed', pillIcon: '🗑️'
      });
    },
    'bd'
  );
};

// ── INCOME LOGIC ──
async function loadIncome() {
  try {
    const snap = await getDoc(doc(db, 'wealth_settings', 'income'));
    if (snap.exists()) {
      incomeData = snap.data();
      if ($('inc-monthly')) $('inc-monthly').value = incomeData.monthly || '';
      if ($('inc-ctc')) $('inc-ctc').value = incomeData.ctc || '';
      renderIncomeAnalysis();
      renderDashboard();
    }
    setSyncStatus('live');
  } catch(e) { console.warn("Income load failed", e); }
}

window.saveIncome = async function() {
  const m = parseFloat($('inc-monthly').value) || 0;
  const c = parseFloat($('inc-ctc').value) || 0;
  
  await setRecord('wealth_settings', 'income', { monthly: m, ctc: c }, { pillMsg: 'Income Saved', pillIcon: '💵' });
  incomeData = { monthly: m, ctc: c };
  renderIncomeAnalysis();
  renderDashboard();
};

function renderIncomeAnalysis() {
  const el = $('income-analysis');
  if (!el) return;
  
  const { monthly, ctc } = incomeData;
  if (!monthly && !ctc) {
    el.innerHTML = '<div class="es">Enter your income above to see analysis.</div>';
    return;
  }

  const annualInHand = monthly * 12;
  const taxDeductions = ctc - annualInHand;
  
  const needs = monthly * 0.5;
  const wants = monthly * 0.3;
  const savings = monthly * 0.2;

  el.innerHTML = `
    <div class="grid g3 mb">
      <div class="sc t"><div class="lbl">Monthly In-Hand</div><div class="amt">₹${fmtAmt(monthly)}</div><div class="sub">Yearly: ₹${fmtAmt(annualInHand)}</div></div>
      <div class="sc e"><div class="lbl">Est. Yearly Tax & Deductions</div><div class="amt">₹${fmtAmt(taxDeductions)}</div><div class="sub">CTC - In-Hand</div></div>
      <div class="sc a"><div class="lbl">Daily Allowance</div><div class="amt">₹${fmtAmt(monthly/30)}</div><div class="sub">Safe to spend per day</div></div>
    </div>

    <div class="pnl">
      <h3>📊 The 50/30/20 Budget Rule</h3>
      <p class="hint" style="margin-bottom:12px">Based on your monthly in-hand salary of ₹${fmtAmt(monthly)}.</p>
      
      <div class="pct-row">
        <span class="pct-label">Needs (50%)</span>
        <div class="pct-track"><div class="pct-fill" style="width:50%; background:var(--p);"></div></div>
        <span class="pct-amt">₹${fmtAmt(needs)}</span>
      </div>
      <div class="pct-row">
        <span class="pct-label">Wants (30%)</span>
        <div class="pct-track"><div class="pct-fill" style="width:30%; background:var(--warn);"></div></div>
        <span class="pct-amt">₹${fmtAmt(wants)}</span>
      </div>
      <div class="pct-row">
        <span class="pct-label">Savings (20%)</span>
        <div class="pct-track"><div class="pct-fill" style="width:20%; background:var(--ok);"></div></div>
        <span class="pct-amt">₹${fmtAmt(savings)}</span>
      </div>
      <div class="ibx okb" style="margin-top:14px">
        💡 <b>Tip:</b> Since your rent is ₹10,500, your "Needs" budget covers it perfectly. You have a massive opportunity to save money for your future.
      </div>
    </div>
  `;
}

// ── BANK LOGIC ──
function loadBanks() {
  subscribeCollection('wealth_banks', rows => {
    banks = rows;
    setSyncStatus('live');
    renderBanks();
    renderDashboard();
  });
  
  subscribeCollection('wealth_reconciliations', rows => {
    reconciliations = rows.sort((a,b) => b.month.localeCompare(a.month));
    renderReconciliations();
    renderBanks(); 
    renderDashboard();
  });

  subscribeCollection('expenses', rows => {
    householdExpenses = rows.filter(e => e.category !== 'No Expense');
    renderReconciliations();
  });
}

window.saveBank = async function() {
  const name = $('bank-name').value.trim();
  const type = $('bank-type').value;
  const bal = parseFloat($('bank-bal').value) || 0;
  const owner = $('bank-owner').value;
  
  if (!name) { toast('Enter account name', 'error'); return; }
  if (!owner) { toast('Please add a family member in Settings first.', 'error'); return; }
  
  await addRecord('wealth_banks', { name, type, balance: bal, owner }, {
    pillMsg: 'Bank Account Added', pillIcon: '🏦', historyAction: ACT.CREATE
  });
  
  $('bank-name').value = '';
  $('bank-bal').value = '';
};

function renderBanks() {
  const tb = $('bank-tbody');
  if (!tb) return;
  
  if (!banks.length) {
    tb.innerHTML = '<tr><td colspan="5" class="es">No accounts added yet.</td></tr>';
    if ($('bank-total-badge')) $('bank-total-badge').textContent = '₹0.00';
    return;
  }

  const reconSelect = $('recon-bank');
  if (reconSelect) {
    const currentVal = reconSelect.value;
    reconSelect.innerHTML = '<option value="">— Select Account —</option>' + 
      banks.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('');
    if (currentVal) reconSelect.value = currentVal;
  }

  let grandTotal = 0;
  
  tb.innerHTML = banks.map(b => {
    const bankRecs = reconciliations.filter(r => r.bankId === b.id).sort((a,b) => b.month.localeCompare(a.month));
    const latestBal = bankRecs.length > 0 ? bankRecs[0].balance : (+b.balance || 0);
    grandTotal += latestBal;
    
    const ownerName = familyMembers.find(m => m.id === b.owner)?.name || 'Me';

    return `<tr>
      <td><b>${esc(b.name)}</b></td>
      <td class="dc">${esc(ownerName)}</td>
      <td><span class="cb">${esc(b.type)}</span></td>
      <td class="amc">₹${fmtAmt(latestBal)}</td>
      <td><button class="btn bd bxs" onclick="deleteBank('${b.id}')" type="button">🗑️</button></td>
    </tr>`;
  }).join('');
  
  if ($('bank-total-badge')) $('bank-total-badge').textContent = `₹${fmtAmt(grandTotal)}`;
}

window.deleteBank = async function(id) {
  showConfirm('Delete Bank', 'Are you sure you want to remove this bank account?', 'Delete', async () => {
    await deleteRecord('wealth_banks', id, { pillMsg: 'Bank Removed', historyAction: ACT.DELETE });
  }, 'bd');
};

window.saveReconciliation = async function() {
  const bankId = $('recon-bank').value;
  const month = $('recon-month').value;
  const balance = parseFloat($('recon-balance').value);

  if (!bankId) { toast('Select a bank account', 'error'); return; }
  if (!month) { toast('Select a month', 'error'); return; }
  if (isNaN(balance)) { toast('Enter a valid balance', 'error'); return; }

  const docId = `${bankId}_${month}`;
  
  await setRecord('wealth_reconciliations', docId, {
    bankId, month, balance
  }, {
    pillMsg: 'Balance Updated', pillIcon: '🏦'
  });

  $('recon-balance').value = '';
};

function renderReconciliations() {
  const tb = $('recon-tbody');
  if (!tb) return;
  
  if (!reconciliations.length) {
    tb.innerHTML = '<tr><td colspan="7" class="es">No monthly updates yet.</td></tr>';
    return;
  }

  tb.innerHTML = reconciliations.map(rec => {
    const bankName = banks.find(b => b.id === rec.bankId)?.name || 'Unknown Bank';
    
    const bankRecs = reconciliations.filter(r => r.bankId === rec.bankId).sort((a,b) => a.month.localeCompare(b.month));
    const recIndex = bankRecs.findIndex(r => r.month === rec.month);
    let openingBal = 0;
    
    if (recIndex > 0) {
      openingBal = bankRecs[recIndex - 1].balance;
    } else {
      const bank = banks.find(b => b.id === rec.bankId);
      openingBal = bank ? (+bank.balance || 0) : 0;
    }

    const monthlyIncome = incomeData.monthly || 0;
    const expectedAvailable = openingBal + monthlyIncome;
    const actualSpent = expectedAvailable - rec.balance;

    const loggedSpent = householdExpenses
      .filter(e => e.date.startsWith(rec.month))
      .reduce((s, e) => s + (+e.amount || 0), 0);

    const variance = actualSpent - loggedSpent;
    const varClass = Math.abs(variance) < 100 ? 'eq' : (variance > 0 ? 'up' : 'down');

    return `<tr>
      <td><b>${monthLabel(rec.month)}</b></td>
      <td>${esc(bankName)}</td>
      <td class="dc">₹${fmtAmt(openingBal)}</td>
      <td class="dc">₹${fmtAmt(rec.balance)}</td>
      <td class="amc" style="color:var(--err)">₹${fmtAmt(actualSpent)}</td>
      <td class="dc">₹${fmtAmt(loggedSpent)}</td>
      <td class="amc ${varClass}">${variance > 0 ? '+' : ''}₹${fmtAmt(variance)}</td>
    </tr>`;
  }).join('');
}

// ── DASHBOARD ──
function renderDashboard() {
  const cards = $('wealth-summary-cards');
  if (!cards) return;
  
  const filterMember = $('dash-view-filter')?.value || 'all';
  const filterByOwner = (arr) => filterMember === 'all' ? arr : arr.filter(item => item.owner === filterMember);

  const viewBanks = filterByOwner(banks);
  const viewInvestments = filterByOwner(investments);
  const viewProperties = filterByOwner(properties);
  const viewLoans = filterByOwner(loans);

  let totalBank = 0;
  viewBanks.forEach(b => {
    const bankRecs = reconciliations.filter(r => r.bankId === b.id).sort((a,b) => b.month.localeCompare(a.month));
    const latestBal = bankRecs.length > 0 ? bankRecs[0].balance : (+b.balance || 0);
    totalBank += latestBal;
  });

  const totalInv = viewInvestments.reduce((s, i) => s + (+i.value || 0), 0);
  const totalProp = viewProperties.reduce((s, p) => s + (+p.value || 0), 0);
  const totalLoans = viewLoans.reduce((s, l) => s + (+l.value || 0), 0);
  
  const totalAssets = totalBank + totalInv + totalProp;
  const netWorth = totalAssets - totalLoans;
  
  const titleSuffix = filterMember === 'all' ? 'Total Family' : (familyMembers.find(m => m.id === filterMember)?.name || 'Family');

  cards.innerHTML = `
    <div class="sc"><div class="lbl">Total Cash (Bank)</div><div class="amt">₹${fmtAmt(totalBank)}</div><div class="sub">${titleSuffix} · ${viewBanks.length} accounts</div></div>
    <div class="sc t"><div class="lbl">Investments & Property</div><div class="amt">₹${fmtAmt(totalInv + totalProp)}</div><div class="sub">${titleSuffix} · ${viewInvestments.length + viewProperties.length} assets</div></div>
    <div class="sc e"><div class="lbl">Total Liabilities</div><div class="amt">₹${fmtAmt(totalLoans)}</div><div class="sub">${titleSuffix} · ${viewLoans.length} loans</div></div>
    <div class="sc a" style="border-top-color: var(--ok) !important;"><div class="lbl">Net Worth</div><div class="amt" style="color:var(--ok)">₹${fmtAmt(netWorth)}</div><div class="sub">${titleSuffix} Assets - Liabilities</div></div>
  `;

  const allocEl = $('dash-allocation');
  if (allocEl) {
    const total = totalAssets || 1; 
    allocEl.innerHTML = `
      <div class="pct-row"><span class="pct-label">Bank</span><div class="pct-track"><div class="pct-fill" style="width:${(totalBank/total)*100}%; background:var(--p);"></div></div><span class="pct-pct">${((totalBank/total)*100).toFixed(0)}%</span></div>
      <div class="pct-row"><span class="pct-label">Investments</span><div class="pct-track"><div class="pct-fill" style="width:${(totalInv/total)*100}%; background:var(--acc);"></div></div><span class="pct-pct">${((totalInv/total)*100).toFixed(0)}%</span></div>
      <div class="pct-row"><span class="pct-label">Property</span><div class="pct-track"><div class="pct-fill" style="width:${(totalProp/total)*100}%; background:var(--warn);"></div></div><span class="pct-pct">${((totalProp/total)*100).toFixed(0)}%</span></div>
    `;
  }
}

// ═══════════════════════════════════════════════════════════
// INVESTMENTS
// ═══════════════════════════════════════════════════════════
function loadInvestments() {
  subscribeCollection('wealth_investments', rows => {
    investments = rows;
    renderInvestments();
    renderDashboard();
  });
}

window.saveInvest = async function() {
  const name = $('inv-name').value.trim();
  const type = $('inv-type').value;
  const val = parseFloat($('inv-val').value) || 0;
  const owner = $('inv-owner').value;
  
  if (!name) { toast('Enter asset name', 'error'); return; }
  if (!owner) { toast('Please add a family member in Settings first.', 'error'); return; }
  
  await addRecord('wealth_investments', { name, type, value: val, owner }, {
    pillMsg: 'Investment Added', pillIcon: '📈', historyAction: ACT.CREATE
  });
  
  $('inv-name').value = '';
  $('inv-val').value = '';
};

function renderInvestments() {
  const tb = $('inv-tbody');
  if (!tb) return;
  
  if (!investments.length) {
    tb.innerHTML = '<tr><td colspan="5" class="es">No investments added yet.</td></tr>';
    if ($('inv-total-badge')) $('inv-total-badge').textContent = '₹0.00';
    return;
  }

  let total = 0;
  tb.innerHTML = investments.map(i => {
    total += (+i.value || 0);
    const ownerName = familyMembers.find(m => m.id === i.owner)?.name || 'Me';
    return `<tr>
      <td><b>${esc(i.name)}</b></td>
      <td class="dc">${esc(ownerName)}</td>
      <td><span class="cb on">${esc(i.type)}</span></td>
      <td class="amc">₹${fmtAmt(i.value)}</td>
      <td><button class="btn bd bxs" onclick="deleteInvest('${i.id}')" type="button">🗑️</button></td>
    </tr>`;
  }).join('');
  
  if ($('inv-total-badge')) $('inv-total-badge').textContent = `₹${fmtAmt(total)}`;
}

window.deleteInvest = async function(id) {
  showConfirm('Delete Investment', 'Are you sure?', 'Delete', async () => {
    await deleteRecord('wealth_investments', id, { pillMsg: 'Removed', historyAction: ACT.DELETE });
  }, 'bd');
};

// ═══════════════════════════════════════════════════════════
// PROPERTY
// ═══════════════════════════════════════════════════════════
function loadProperties() {
  subscribeCollection('wealth_properties', rows => {
    properties = rows;
    renderProperties();
    renderDashboard();
  });
}

window.saveProperty = async function() {
  const name = $('prop-name').value.trim();
  const type = $('prop-type').value;
  const val = parseFloat($('prop-val').value) || 0;
  const owner = $('prop-owner').value;
  
  if (!name) { toast('Enter property name', 'error'); return; }
  if (!owner) { toast('Please add a family member in Settings first.', 'error'); return; }
  
  await addRecord('wealth_properties', { name, type, value: val, owner }, {
    pillMsg: 'Property Added', pillIcon: '🏠', historyAction: ACT.CREATE
  });
  
  $('prop-name').value = '';
  $('prop-val').value = '';
};

function renderProperties() {
  const tb = $('prop-tbody');
  if (!tb) return;
  
  if (!properties.length) {
    tb.innerHTML = '<tr><td colspan="5" class="es">No properties added yet.</td></tr>';
    if ($('prop-total-badge')) $('prop-total-badge').textContent = '₹0.00';
    return;
  }

  let total = 0;
  tb.innerHTML = properties.map(p => {
    total += (+p.value || 0);
    const ownerName = familyMembers.find(m => m.id === p.owner)?.name || 'Me';
    return `<tr>
      <td><b>${esc(p.name)}</b></td>
      <td class="dc">${esc(ownerName)}</td>
      <td><span class="cb">${esc(p.type)}</span></td>
      <td class="amc">₹${fmtAmt(p.value)}</td>
      <td><button class="btn bd bxs" onclick="deleteProperty('${p.id}')" type="button">🗑️</button></td>
    </tr>`;
  }).join('');
  
  if ($('prop-total-badge')) $('prop-total-badge').textContent = `₹${fmtAmt(total)}`;
}

window.deleteProperty = async function(id) {
  showConfirm('Delete Property', 'Are you sure?', 'Delete', async () => {
    await deleteRecord('wealth_properties', id, { pillMsg: 'Removed', historyAction: ACT.DELETE });
  }, 'bd');
};

// ═══════════════════════════════════════════════════════════
// LOANS
// ═══════════════════════════════════════════════════════════
function loadLoans() {
  subscribeCollection('wealth_loans', rows => {
    loans = rows;
    renderLoans();
    renderDashboard();
  });
}

window.saveLoan = async function() {
  const name = $('loan-name').value.trim();
  const type = $('loan-type').value;
  const val = parseFloat($('loan-val').value) || 0;
  const owner = $('loan-owner').value;
  
  if (!name) { toast('Enter loan name', 'error'); return; }
  if (!owner) { toast('Please add a family member in Settings first.', 'error'); return; }
  
  await addRecord('wealth_loans', { name, type, value: val, owner }, {
    pillMsg: 'Loan Added', pillIcon: '💳', historyAction: ACT.CREATE
  });
  
  $('loan-name').value = '';
  $('loan-val').value = '';
};

function renderLoans() {
  const tb = $('loan-tbody');
  if (!tb) return;
  
  if (!loans.length) {
    tb.innerHTML = '<tr><td colspan="5" class="es">No loans added yet.</td></tr>';
    if ($('loan-total-badge')) $('loan-total-badge').textContent = '₹0.00';
    return;
  }

  let total = 0;
  tb.innerHTML = loans.map(l => {
    total += (+l.value || 0);
    const ownerName = familyMembers.find(m => m.id === l.owner)?.name || 'Me';
    return `<tr>
      <td><b>${esc(l.name)}</b></td>
      <td class="dc">${esc(ownerName)}</td>
      <td><span class="cb red">${esc(l.type)}</span></td>
      <td class="amc">₹${fmtAmt(l.value)}</td>
      <td><button class="btn bd bxs" onclick="deleteLoan('${l.id}')" type="button">🗑️</button></td>
    </tr>`;
  }).join('');
  
  if ($('loan-total-badge')) $('loan-total-badge').textContent = `₹${fmtAmt(total)}`;
}

window.deleteLoan = async function(id) {
  showConfirm('Delete Loan', 'Are you sure?', 'Delete', async () => {
    await deleteRecord('wealth_loans', id, { pillMsg: 'Removed', historyAction: ACT.DELETE });
  }, 'bd');
};

/* ═══════════════════════════════════════════════════════════
   TAX OPTIMIZER (New Regime FY 2026-27)
   ═══════════════════════════════════════════════════════════ */
window.calcTax = function() {
  const gross = parseFloat($('tax-gross').value) || 0;

  if (gross <= 0) {
    $('tax-result-cards').innerHTML = '';
    $('tax-breakdown').innerHTML = '<div class="es">Enter your Gross Yearly Income to calculate tax.</div>';
    return;
  }

  const stdDedNew = 75000;
  const taxableNew = Math.max(0, gross - stdDedNew);
  
  let taxNew = 0;
  if (taxableNew > 400000) {
    taxNew += Math.min(taxableNew - 400000, 400000) * 0.05;
    if (taxableNew > 800000) {
      taxNew += Math.min(taxableNew - 800000, 400000) * 0.10;
      if (taxableNew > 1200000) {
        taxNew += Math.min(taxableNew - 1200000, 400000) * 0.15;
        if (taxableNew > 1600000) {
          taxNew += Math.min(taxableNew - 1600000, 400000) * 0.20;
          if (taxableNew > 2000000) {
            taxNew += Math.min(taxableNew - 2000000, 400000) * 0.25;
            if (taxableNew > 2400000) {
              taxNew += (taxableNew - 2400000) * 0.30;
            }
          }
        }
      }
    }
  }

  if (taxableNew <= 1200000) {
    taxNew = Math.max(0, taxNew - 60000);
  }
  
  if (taxableNew > 1200000 && taxableNew <= 1275000) {
    const taxOn12L = 60000; 
    const excessIncome = taxableNew - 1200000;
    const currentTax = taxNew;
    if (currentTax > (taxOn12L + excessIncome)) {
      taxNew = taxOn12L + excessIncome;
    }
  }

  const cessNew = taxNew * 0.04;
  const totalTaxNew = taxNew + cessNew;
  const takeHomeNew = gross - totalTaxNew;
  const monthlyTakeHome = takeHomeNew / 12;
  const effectiveTaxRate = ((totalTaxNew / gross) * 100).toFixed(1);

  $('tax-result-cards').innerHTML = `
    <div class="sc t">
      <div class="lbl">Effective Monthly Take-Home</div>
      <div class="amt">₹${fmtAmt(monthlyTakeHome)}</div>
      <div class="sub">After tax deductions</div>
    </div>
    <div class="sc e">
      <div class="lbl">Effective Tax Rate</div>
      <div class="amt">${effectiveTaxRate}%</div>
      <div class="sub">Of your gross income</div>
    </div>
  `;

  $('tax-breakdown').innerHTML = `
    <div class="tc">
      <div class="th2"><h3>New Regime Breakdown</h3></div>
      <div class="tw"><table style="min-width: 100%;">
        <thead><tr><th>Description</th><th>Amount</th></tr></thead>
        <tbody>
          <tr><td>Gross Income</td><td>₹${fmtAmt(gross)}</td></tr>
          <tr><td>Standard Deduction</td><td class="down">-₹${fmtAmt(stdDedNew)}</td></tr>
          <tr style="background:var(--sec); font-weight:700;"><td>Taxable Income</td><td>₹${fmtAmt(taxableNew)}</td></tr>
          <tr><td>Tax on Income (Before Rebate)</td><td>₹${fmtAmt(taxNew + (taxableNew <= 1200000 ? 60000 : 0))}</td></tr>
          ${taxableNew <= 1200000 ? `<tr><td>Section 87A Rebate</td><td class="down">-₹60,000</td></tr>` : ''}
          <tr><td>Health & Ed. Cess (4%)</td><td>₹${fmtAmt(cessNew)}</td></tr>
          <tr style="background:var(--sec); font-weight:800; color:var(--err);"><td>Total Tax Payable</td><td>₹${fmtAmt(totalTaxNew)}</td></tr>
          <tr style="font-weight:800; color:var(--ok);"><td>Yearly Take-Home</td><td>₹${fmtAmt(takeHomeNew)}</td></tr>
        </tbody>
      </table></div>
    </div>
    ${taxableNew <= 1200000 ? `<div class="ibx okb" style="margin-top:10px">🎉 <b>Zero Tax!</b> Because your taxable income is under ₹12 Lakhs, the Section 87A rebate wipes out your entire tax liability.</div>` : ''}
  `;
};

// Hook into the tab switcher
window.__onTabChange = (tabId) => {
  if (tabId === 'dashboard') {
    renderDashboard();
  } else if (tabId === 'income') {
    renderIncomeAnalysis();
    if ($('tax-gross') && !$('tax-gross').value && incomeData.ctc > 0) {
      $('tax-gross').value = incomeData.ctc;
      calcTax();
    }
  } else if (tabId === 'bank') {
    if ($('recon-month') && !$('recon-month').value) {
      const now = new Date();
      $('recon-month').value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    }
    renderBanks();
    renderReconciliations();
  }
};

// ═══════════════════════════════════════════════════════════
// MOBILE MENU TOGGLE (For Wealth.html)
// ═══════════════════════════════════════════════════════════
window.toggleMobileMenu = function() {
  const sidebar = document.querySelector('.sidebar');
  const backdrop = document.getElementById('mobile-backdrop');
  
  if (sidebar && backdrop) {
    sidebar.classList.toggle('mobile-open');
    backdrop.classList.toggle('show');
  }
};

// Close menu when clicking a link on mobile
document.addEventListener('DOMContentLoaded', () => {
  const menuLinks = document.querySelectorAll('.side-nav .tb, .side-nav a');
  menuLinks.forEach(link => {
    link.addEventListener('click', () => {
      if (window.innerWidth <= 900) {
        const sidebar = document.querySelector('.sidebar');
        const backdrop = document.getElementById('mobile-backdrop');
        if (sidebar && sidebar.classList.contains('mobile-open')) {
          sidebar.classList.remove('mobile-open');
          backdrop.classList.remove('show');
        }
      }
    });
  });
});