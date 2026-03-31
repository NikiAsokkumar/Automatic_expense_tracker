let barChart = null;
let pieChart = null;
let budgetChart = null;
let deleteId = null;
let currentEditId = null;
let currentTotalExpense = 0;
let currentPage = 1;
const rowsPerPage = 10;
let allExpenses = [];

const yearSel  = document.getElementById("year");
const monthSel = document.getElementById("month");
const applyBtn = document.getElementById("applyBtn");

const tableBody = document.getElementById("expenseTable");
const barEl = document.getElementById("barChart");
const pieEl = document.getElementById("pieChart");

// =============================
// Budget persistence helpers
// =============================
function getSavedBudget() {
    return Number(localStorage.getItem("monthlyBudget")) || 0;
}

// =============================
// INCOME HELPERS (STEP 3)
// =============================
function getSavedIncome() {
    return Number(localStorage.getItem("monthlyIncome")) || 0;
}

function saveIncome() {
    const input = document.getElementById("incomeInput");
    const value = Number(input.value);

    if (!value || value <= 0) {
        alert("Enter valid income");
        return;
    }

    localStorage.setItem("monthlyIncome", value);
    updateIncomeUI();
}

function updateIncomeUI() {
    const income = getSavedIncome();

    document.getElementById("totalIncomeText").innerText =
        `Rs. ${income}`;

    const balance = income - currentTotalExpense;

    document.getElementById("balanceText").innerText =
        `Rs. ${balance < 0 ? 0 : balance}`;
}

function saveBudget() {
    const input = document.getElementById("budgetInput");
    const value = Number(input.value);

    if (!value || value <= 0) {
        alert("Enter a valid budget");
        return;
    }

    localStorage.setItem("monthlyBudget", value);

    // reload charts with new budget
    loadAll();
}

/* ----------------------------
   YEARS
----------------------------- */
async function loadYears() {
    const res = await fetch("/analytics/years");
    const years = await res.json();

    yearSel.innerHTML = "";
    years.forEach(y => {
        const opt = document.createElement("option");
        opt.value = y;
        opt.textContent = y;
        yearSel.appendChild(opt);
    });
}

/* ----------------------------
   TABLE
----------------------------- */
async function loadTable() {
    const view = document.getElementById("view").value;
    const week = document.getElementById("week").value;

    let url = `/api/expenses?year=${yearSel.value}&month=${monthSel.value}`;

    if (view === "weekly") {
        url += `&view=weekly&week=${week}`;
    }

    allExpenses = await fetch(url).then(r => r.json());

    currentPage = 1; // filter change aana page reset
    renderTable();
    renderPagination();
}
function renderTable() {
    tableBody.innerHTML = "";

    if (!allExpenses.length) {
        tableBody.innerHTML =
            `<tr><td colspan="6" align="center">No records found</td></tr>`;
        return;
    }

    const start = (currentPage - 1) * rowsPerPage;
    const end = start + rowsPerPage;
    const pageData = allExpenses.slice(start, end);

    pageData.forEach(r => {
        tableBody.innerHTML += `
            <tr>
                <td>${r.date}</td>
                <td>${r.description}</td>
                <td>${r.amount}</td>
                <td>${r.category}</td>
                <td>
                    <button class="btn-edit"
                        onclick="handleEditClick(this)"
                        data-id="${r.id}"
                        data-desc="${r.description}"
                        data-amt="${parseInt(r.amount.replace('Rs. ', ''))}"
                        data-date="${r.raw_date}">
                        Edit
                    </button>
                </td>
                <td>
                    <button class="btn-delete"
                        onclick="deleteExpense(${r.id})">
                        Delete
                    </button>
                </td>
            </tr>
        `;
    });
}

function renderPagination() {
    const pagination = document.getElementById("pagination");
    pagination.innerHTML = "";

    const totalPages = Math.ceil(allExpenses.length / rowsPerPage);

    if (totalPages <= 1) return;

    // PREV
    if (currentPage > 1) {
        const prev = document.createElement("button");
        prev.innerText = "Prev";
        prev.onclick = () => {
            currentPage--;
            renderTable();
            renderPagination();
        };
        pagination.appendChild(prev);
    }

    // PAGE NUMBERS
    for (let i = 1; i <= totalPages; i++) {
        const btn = document.createElement("button");
        btn.innerText = i;
        if (i === currentPage) btn.classList.add("active");

        btn.onclick = () => {
            currentPage = i;
            renderTable();
            renderPagination();
        };

        pagination.appendChild(btn);
    }

    // NEXT
    if (currentPage < totalPages) {
        const next = document.createElement("button");
        next.innerText = "Next";
        next.onclick = () => {
            currentPage++;
            renderTable();
            renderPagination();
        };
        pagination.appendChild(next);
    }
}

/* ----------------------------
   CHARTS – 🛑 INFINITE LOOP FIX
----------------------------- */
async function loadCharts() {

    // 🔒 FIXED HEIGHT (NO AUTO RESIZE)
    barEl.height = 300;

    const barData = await fetch(
        `/analytics/bar?year=${yearSel.value}&month=${monthSel.value}`
    ).then(r => r.json());

    const pieData = await fetch(
        `/analytics/pie?year=${yearSel.value}&month=${monthSel.value}`
    ).then(r => r.json());

    if (barChart) barChart.destroy();
    if (pieChart) pieChart.destroy();

    const totalExpense = barData.length ? barData[0].total : 0;
    // 🔗 load budget vs spent chart
    loadBudgetChart(totalExpense);

    currentTotalExpense = totalExpense;
    updateIncomeUI();

    /* -------- BAR CHART (TOTAL ONLY) -------- */
    barChart = new Chart(barEl, {
        type: "bar",
        data: {
            labels: ["Total Expense"],
            datasets: [{
                data: [totalExpense],
                backgroundColor: (ctx) => {
                const gradient = ctx.chart.ctx.createLinearGradient(0, 0, 0, 300);
                gradient.addColorStop(0, "#6a7cff");
                gradient.addColorStop(1, "#b3c2ff");
                return gradient;
            },
            borderRadius: 14,
            barThickness: 60

            }]
        },
        options: {
            responsive: false,          // 🔴 STOP AUTO RESIZE
            animation: false,           // 🔴 STOP LOOP
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: "#2b2f4c",
                    titleColor: "#fff",
                    bodyColor: "#fff",
                    cornerRadius: 8,
                    padding: 12
                }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: {
                        font: { size: 14 }
                    }
                },
                y: {
                    grid: { color: "#eef1ff" },
                    beginAtZero: true
                }
            }
        }
    });

    /* -------- PIE CHART -------- */
    pieChart = new Chart(pieEl, {
        type: "pie",
        data: {
            labels: pieData.map(d => d.category),
            datasets: [{
                data: pieData.map(d => d.total),
                backgroundColor: [
                "#4dabf7",   // Food
                "#ff6b8a",   // Others
                "#ffa94d",   // Transport
                "#ffd166"    // Utilities
            ],
            borderWidth: 3,
            borderColor: "#fff",
            hoverOffset: 18
            }]
        },
        options: {
            responsive: false,
            animation: false,
            plugins: {
                legend: {
                    position: "top",
                    labels: {
                        usePointStyle: true,
                        padding: 18,
                        font: { size: 14 }
                    }
                },
                tooltip: {
                    backgroundColor: "#2b2f4c",
                    titleColor: "#fff",
                    bodyColor: "#fff",
                    cornerRadius: 8
                }
            }
        }
    }); 
}

/* ----------------------------
   LOAD ALL
----------------------------- */
function loadAll() {
    loadTable();
    loadCharts();
}

applyBtn.addEventListener("click", loadAll);

/* INIT */
loadYears().then(loadAll);

/* OPEN EDIT MODAL */
function openEditModal(id, desc, amt, date) {
    currentEditId = id;

    document.getElementById("modalTitle").innerText = "Edit Your Expense";
    document.getElementById("descInput").value = desc;
    document.getElementById("amtInput").value = amt;
    document.getElementById("dateInput").value = date;

    document.getElementById("expenseModal").style.display = "flex";
}

/* CLOSE MODAL */
function closeModal() {
    document.getElementById("expenseModal").style.display = "none";
    currentEditId = null;
}

/* OPEN ADD MODAL */
function openAddModal() {
    currentEditId = null;

    document.getElementById("modalTitle").innerText = "Add Your Expense";
    document.getElementById("descInput").value = "";
    document.getElementById("amtInput").value = "";

    document.getElementById("dateInput").value =
        new Date().toISOString().split("T")[0];
        
    document.getElementById("expenseModal").style.display = "flex";
}


/* SAVE EDIT */
async function saveExpense() {
    const desc = document.getElementById("descInput").value;
    const amt  = document.getElementById("amtInput").value;
    const date = document.getElementById("dateInput").value;

    if (!desc || !amt) {
        alert("Fill all fields");
        return;
    }

    // 🔥 ADD
    if (currentEditId === null) {
        await fetch("/api/expense/add_auto", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                description: desc,
                amount: amt,
                date: date
            })
        });
    }
    
    // 🔥 EDIT
    else {
        await fetch("/api/expense/edit", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                id: currentEditId,
                description: desc,
                amount: amt,
                date: date
            })
        });
    }

    closeModal();
    loadAll();
}

/* OPEN DELETE MODAL */
function deleteExpense(id) {
    deleteId = id;
    document.getElementById("deleteModal").style.display = "flex";
}

/* CLOSE DELETE MODAL */
function closeDeleteModal() {
    document.getElementById("deleteModal").style.display = "none";
    deleteId = null;
}

/* CONFIRM DELETE */
async function confirmDelete() {
    if (deleteId === null) return;

    await fetch("/api/expense/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: deleteId })
    });

    closeDeleteModal();
    loadAll();
}

// 🔥 EDIT BUTTON HANDLER (ADD THIS)
function handleEditClick(btn) {
    currentEditId = btn.dataset.id;

    document.getElementById("modalTitle").innerText = "Edit Expense";
    document.getElementById("descInput").value = btn.dataset.desc;
    document.getElementById("amtInput").value = btn.dataset.amt;
    document.getElementById("dateInput").value = btn.dataset.date;

    document.getElementById("expenseModal").style.display = "flex";
} 

// =============================
// Helper: Month-Year Label
// =============================
function getCurrentMonthLabel() {
    const year = yearSel.value;
    const month = monthSel.value;

    const monthNames = {
        "01": "Jan","02": "Feb","03": "Mar","04": "Apr",
        "05": "May","06": "Jun","07": "Jul","08": "Aug",
        "09": "Sep","10": "Oct","11": "Nov","12": "Dec"
    };

    return `${monthNames[month]} ${year}`;
}

/* =============================
   BUDGET vs SPENT CHART (STEP 3)
   Overlapping Logic
============================= */
function loadBudgetChart(totalSpent) {

    const budgetValue = getSavedBudget();
    if (!budgetValue) return;   // budget set pannala na chart varathu

    const canvas = document.getElementById("budgetChart");
    if (!canvas) return;

    canvas.height = 300;
    canvas.width = 700;

    if (budgetChart) budgetChart.destroy();

    const remaining = Math.max(budgetValue - totalSpent, 0);
    const isExceeded = totalSpent > budgetValue;

    const percentUsed = Math.round((totalSpent / budgetValue) * 100);

    const spentData  = [totalSpent];
    const budgetData = [budgetValue];

    budgetChart = new Chart(canvas, {
        type: "bar",
        data: {
            labels: [getCurrentMonthLabel()],
            datasets: [

                // 🟢 / 🔴 SPENT (FRONT)
                {
                    label: "Spent",
                    data: [totalSpent],
                    backgroundColor: isExceeded ? "#ff4d4f" : "#51cf66",
                    borderRadius: 14,
                    barThickness: 50,
                    stack: "budget",
                },

                // 🔵 REMAINING BUDGET (BACK)
                {
                    label: "Remaining Budget",
                    data: [remaining],
                    backgroundColor: "rgba(77, 171, 247, 0.6)",
                    borderRadius: 18,
                    barThickness: 50,
                    stack: "budget"
                }
            ]
        },
        options: {
            responsive: false,
            interaction: {
                mode: "nearest",
                intersect: true
            },
            onClick: (evt, elements) => {
                if (!elements.length) return;

                const element = elements[0];
                const datasetIndex = element.datasetIndex;

                const infoBox = document.getElementById("budgetInfoText");
                infoBox.style.display = "block";

                if (datasetIndex === 0) {
                    // 🟢 SPENT
                    infoBox.innerText = `💸 You have spent ₹${totalSpent}`;
                    infoBox.style.color = "#2f9e44";
                }

                if (datasetIndex === 1) {
                    // 🔵 REMAINING
                    infoBox.innerText = `💰 Remaining balance ₹${remaining}`;
                    infoBox.style.color = "#1971c2";
                }
            },
            plugins: {
                legend: {
                    position: "top",
                    labels: { usePointStyle: true }
                },

                tooltip: { enabled: false },

                // 🔴 PERCENTAGE TEXT PLUGIN
                afterDraw: (chart) => {
                    const { ctx, scales: { y } } = chart;
                    const meta = chart.getDatasetMeta(0);
                    if (!meta?.data?.length) return;

                    const x = meta.data[0].x;
                    const yVal = Math.min(totalSpent, budgetValue);

                    ctx.save();
                    ctx.font = "600 13px Segoe UI";
                    ctx.fillStyle = isExceeded ? "#ff4d4f" : "#2b2f4c";
                    ctx.textAlign = "center";
                    ctx.fillText(
                        `${percentUsed}% used`,
                        x,
                        y.getPixelForValue(yVal) - 10
                    );
                    ctx.restore();
                },

                // 🔴 BUDGET LIMIT LINE
                annotation: {
                    annotations: {
                        limit: {
                            type: "line",
                            yMin: budgetValue,
                            yMax: budgetValue,
                            borderColor: "#ff4d4f",
                            borderWidth: 2,
                            borderDash: [6, 6],
                            label: {
                                enabled: true,
                                content: "Budget Limit",
                                backgroundColor: "#ff4d4f",
                                color: "#fff",
                                position: "end"
                            }
                        }
                    }
                }
            },
            scales: {
                x: {
                    stacked: true,
                    grid: { display: false }
                },
                y: {
                    stacked: true,
                    beginAtZero: true,
                    grid: { color: "#eef1ff" }
                }
            }
        }
    });
}
window.addEventListener("DOMContentLoaded", () => {

    // ✅ Budget autofill
    const savedBudget = getSavedBudget();
    if (savedBudget) {
        const budgetInput = document.getElementById("budgetInput");
        if (budgetInput) budgetInput.value = savedBudget;
    }

    // ✅ Income autofill
    const savedIncome = getSavedIncome();
    if (savedIncome) {
        const incomeInput = document.getElementById("incomeInput");
        if (incomeInput) incomeInput.value = savedIncome;
    }

    // ✅ Initial balance update
    updateIncomeUI();
});
