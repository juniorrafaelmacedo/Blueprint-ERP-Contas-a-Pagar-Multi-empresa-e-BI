// ============================================
// GLOBAL STATE
// ============================================
const API_BASE = '/api'
const COMPANY_ID = 1 // Default company

let costCenters = []
let accounts = []
let vendors = []
let splits = []

// ============================================
// UTILITY FUNCTIONS
// ============================================
function formatCurrency(value) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  }).format(value || 0)
}

function formatDate(dateString) {
  if (!dateString) return '-'
  const date = new Date(dateString)
  return date.toLocaleDateString('pt-BR')
}

function getStatusBadge(status) {
  const badges = {
    'OPEN': '<span class="px-2 py-1 text-xs rounded bg-gray-200 text-gray-800">Aberto</span>',
    'PENDING_APPROVAL': '<span class="px-2 py-1 text-xs rounded bg-yellow-200 text-yellow-800">Em Aprovação</span>',
    'APPROVED': '<span class="px-2 py-1 text-xs rounded bg-blue-200 text-blue-800">Aprovado</span>',
    'SCHEDULED': '<span class="px-2 py-1 text-xs rounded bg-indigo-200 text-indigo-800">Agendado</span>',
    'PAID': '<span class="px-2 py-1 text-xs rounded bg-green-200 text-green-800">Pago</span>',
    'CANCELLED': '<span class="px-2 py-1 text-xs rounded bg-red-200 text-red-800">Cancelado</span>'
  }
  return badges[status] || status
}

// ============================================
// TAB NAVIGATION
// ============================================
function showTab(tabName) {
  // Hide all tab contents
  document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'))
  
  // Remove active class from all tabs
  document.querySelectorAll('.tab-button').forEach(el => {
    el.classList.remove('active', 'border-blue-500', 'text-blue-600')
    el.classList.add('border-transparent', 'text-gray-500')
  })
  
  // Show selected tab content
  document.getElementById(`content-${tabName}`).classList.remove('hidden')
  
  // Add active class to selected tab
  const activeTab = document.getElementById(`tab-${tabName}`)
  activeTab.classList.add('active', 'border-blue-500', 'text-blue-600')
  activeTab.classList.remove('border-transparent', 'text-gray-500')
  
  // Load data for specific tabs
  if (tabName === 'invoices') {
    loadInvoices()
  } else if (tabName === 'create') {
    loadFormData()
  } else if (tabName === 'reports') {
    loadReports()
  } else if (tabName === 'config') {
    loadConfig()
  }
}

// ============================================
// DASHBOARD
// ============================================
async function loadDashboard() {
  try {
    const response = await axios.get(`${API_BASE}/reports/dashboard?company_id=${COMPANY_ID}`)
    const data = response.data
    
    // Open Invoices
    document.getElementById('open-count').textContent = data.open_invoices.count || 0
    document.getElementById('open-total').textContent = formatCurrency(data.open_invoices.total)
    
    // Overdue Invoices
    document.getElementById('overdue-count').textContent = data.overdue_invoices.count || 0
    document.getElementById('overdue-total').textContent = formatCurrency(data.overdue_invoices.total)
    
    // Paid This Month
    document.getElementById('paid-count').textContent = data.paid_this_month.count || 0
    document.getElementById('paid-total').textContent = formatCurrency(data.paid_this_month.total)
    
    // Next 30 Days
    document.getElementById('next30-count').textContent = data.next_30_days.count || 0
    document.getElementById('next30-total').textContent = formatCurrency(data.next_30_days.total)
    
  } catch (error) {
    console.error('Error loading dashboard:', error)
  }
}

// ============================================
// INVOICES LIST
// ============================================
async function loadInvoices() {
  try {
    const status = document.getElementById('filter-status').value
    let url = `${API_BASE}/invoices?company_id=${COMPANY_ID}`
    if (status) url += `&status=${status}`
    
    const response = await axios.get(url)
    const invoices = response.data
    
    const tableBody = document.getElementById('invoices-table')
    
    if (invoices.length === 0) {
      tableBody.innerHTML = '<tr><td colspan="6" class="px-6 py-4 text-center text-gray-500">Nenhum título encontrado</td></tr>'
      return
    }
    
    tableBody.innerHTML = invoices.map(inv => `
      <tr class="hover:bg-gray-50">
        <td class="px-6 py-4 text-sm">${inv.invoice_number}</td>
        <td class="px-6 py-4 text-sm">${inv.vendor_name}</td>
        <td class="px-6 py-4 text-sm">${formatDate(inv.due_date)}</td>
        <td class="px-6 py-4 text-sm font-semibold">${formatCurrency(inv.amount)}</td>
        <td class="px-6 py-4 text-sm">${getStatusBadge(inv.status)}</td>
        <td class="px-6 py-4 text-sm">
          <div class="flex space-x-2">
            <button onclick="viewInvoice(${inv.id})" class="text-blue-600 hover:text-blue-800" title="Visualizar">
              <i class="fas fa-eye"></i>
            </button>
            ${inv.status === 'PENDING_APPROVAL' ? `
              <button onclick="approveInvoice(${inv.id})" class="text-green-600 hover:text-green-800" title="Aprovar">
                <i class="fas fa-check"></i>
              </button>
              <button onclick="rejectInvoice(${inv.id})" class="text-red-600 hover:text-red-800" title="Rejeitar">
                <i class="fas fa-times"></i>
              </button>
            ` : ''}
            ${inv.status === 'APPROVED' ? `
              <button onclick="scheduleInvoice(${inv.id})" class="text-indigo-600 hover:text-indigo-800" title="Agendar">
                <i class="fas fa-calendar"></i>
              </button>
            ` : ''}
            ${inv.status === 'SCHEDULED' ? `
              <button onclick="payInvoice(${inv.id})" class="text-green-600 hover:text-green-800" title="Pagar">
                <i class="fas fa-money-bill"></i>
              </button>
            ` : ''}
          </div>
        </td>
      </tr>
    `).join('')
    
  } catch (error) {
    console.error('Error loading invoices:', error)
    document.getElementById('invoices-table').innerHTML = 
      '<tr><td colspan="6" class="px-6 py-4 text-center text-red-500">Erro ao carregar títulos</td></tr>'
  }
}

async function viewInvoice(id) {
  try {
    const response = await axios.get(`${API_BASE}/invoices/${id}`)
    const invoice = response.data
    
    let splitDetails = ''
    if (invoice.splits && invoice.splits.length > 0) {
      splitDetails = '<div class="mt-4"><h4 class="font-bold mb-2">Rateio:</h4><ul class="list-disc list-inside space-y-1">'
      invoice.splits.forEach(split => {
        splitDetails += `<li>${split.cost_center_name} (${split.cost_center_code}) - ${split.account_name}: ${formatCurrency(split.amount)}</li>`
      })
      splitDetails += '</ul></div>'
    }
    
    alert(`
      Título #${invoice.invoice_number}
      
      Fornecedor: ${invoice.vendor_name} (${invoice.vendor_cnpj})
      Data: ${formatDate(invoice.invoice_date)}
      Vencimento: ${formatDate(invoice.due_date)}
      Valor: ${formatCurrency(invoice.amount)}
      Status: ${invoice.status}
      
      Descrição: ${invoice.description || '-'}
      ${splitDetails ? '\n\n' + splitDetails : ''}
    `)
  } catch (error) {
    console.error('Error viewing invoice:', error)
    alert('Erro ao visualizar título')
  }
}

async function approveInvoice(id) {
  if (!confirm('Deseja aprovar este título?')) return
  
  try {
    await axios.post(`${API_BASE}/invoices/${id}/approve`, {
      approved_by: 'admin@exemplo.com'
    })
    alert('Título aprovado com sucesso!')
    loadInvoices()
    loadDashboard()
  } catch (error) {
    console.error('Error approving invoice:', error)
    alert('Erro ao aprovar título')
  }
}

async function rejectInvoice(id) {
  const notes = prompt('Motivo da rejeição:')
  if (!notes) return
  
  try {
    await axios.post(`${API_BASE}/invoices/${id}/reject`, {
      rejected_by: 'admin@exemplo.com',
      notes
    })
    alert('Título rejeitado!')
    loadInvoices()
    loadDashboard()
  } catch (error) {
    console.error('Error rejecting invoice:', error)
    alert('Erro ao rejeitar título')
  }
}

async function scheduleInvoice(id) {
  if (!confirm('Deseja agendar este título para pagamento?')) return
  
  try {
    await axios.post(`${API_BASE}/invoices/${id}/schedule`)
    alert('Título agendado para pagamento!')
    loadInvoices()
    loadDashboard()
  } catch (error) {
    console.error('Error scheduling invoice:', error)
    alert('Erro ao agendar título')
  }
}

async function payInvoice(id) {
  const paymentDate = prompt('Data do pagamento (YYYY-MM-DD):', new Date().toISOString().split('T')[0])
  if (!paymentDate) return
  
  const paymentMethod = prompt('Método de pagamento (PIX, BANK_TRANSFER, BOLETO):', 'PIX')
  if (!paymentMethod) return
  
  const reference = prompt('Número do comprovante:')
  if (!reference) return
  
  try {
    const invoiceResponse = await axios.get(`${API_BASE}/invoices/${id}`)
    const invoice = invoiceResponse.data
    
    await axios.post(`${API_BASE}/payments`, {
      company_id: COMPANY_ID,
      invoice_id: id,
      payment_date: paymentDate,
      amount_paid: invoice.amount,
      payment_method: paymentMethod,
      reference_number: reference,
      notes: 'Pagamento via sistema'
    })
    
    alert('Pagamento registrado com sucesso!')
    loadInvoices()
    loadDashboard()
  } catch (error) {
    console.error('Error paying invoice:', error)
    alert('Erro ao registrar pagamento')
  }
}

// ============================================
// CREATE INVOICE FORM
// ============================================
async function loadFormData() {
  try {
    // Load vendors
    const vendorsResponse = await axios.get(`${API_BASE}/vendors?company_id=${COMPANY_ID}`)
    vendors = vendorsResponse.data
    
    const vendorSelect = document.getElementById('vendor_id')
    vendorSelect.innerHTML = '<option value="">Selecione um fornecedor</option>' +
      vendors.map(v => `<option value="${v.id}">${v.legal_name}</option>`).join('')
    
    // Load cost centers
    const ccResponse = await axios.get(`${API_BASE}/cost-centers?company_id=${COMPANY_ID}`)
    costCenters = ccResponse.data
    
    // Load accounts
    const accountsResponse = await axios.get(`${API_BASE}/chart-of-accounts?company_id=${COMPANY_ID}`)
    accounts = accountsResponse.data.filter(a => a.account_type === 'EXPENSE')
    
    // Set default date to today
    document.getElementById('invoice_date').valueAsDate = new Date()
    document.getElementById('due_date').valueAsDate = new Date()
    
    // Clear splits
    splits = []
    document.getElementById('splits-container').innerHTML = ''
    
  } catch (error) {
    console.error('Error loading form data:', error)
  }
}

function addSplit() {
  const splitId = Date.now()
  const splitHtml = `
    <div id="split-${splitId}" class="border rounded-lg p-4 bg-gray-50">
      <div class="flex items-center justify-between mb-4">
        <h4 class="font-medium">Rateio #${splits.length + 1}</h4>
        <button type="button" onclick="removeSplit(${splitId})" class="text-red-600 hover:text-red-800">
          <i class="fas fa-trash"></i>
        </button>
      </div>
      
      <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label class="block text-sm font-medium text-gray-700 mb-2">Centro de Custo *</label>
          <select id="split-cc-${splitId}" required class="w-full border rounded px-3 py-2">
            <option value="">Selecione</option>
            ${costCenters.map(cc => `
              <option value="${cc.id}">${cc.name} (${cc.code})</option>
            `).join('')}
          </select>
        </div>
        
        <div>
          <label class="block text-sm font-medium text-gray-700 mb-2">Conta Contábil *</label>
          <select id="split-account-${splitId}" required class="w-full border rounded px-3 py-2">
            <option value="">Selecione</option>
            ${accounts.map(acc => `
              <option value="${acc.id}">${acc.code} - ${acc.name}</option>
            `).join('')}
          </select>
        </div>
        
        <div>
          <label class="block text-sm font-medium text-gray-700 mb-2">Tipo *</label>
          <select id="split-type-${splitId}" onchange="updateSplitLabel(${splitId})" class="w-full border rounded px-3 py-2">
            <option value="PERCENTAGE">Percentual (%)</option>
            <option value="FIXED_AMOUNT">Valor Fixo (R$)</option>
          </select>
        </div>
        
        <div>
          <label class="block text-sm font-medium text-gray-700 mb-2">
            <span id="split-label-${splitId}">Percentual (%)</span> *
          </label>
          <input type="number" id="split-value-${splitId}" step="0.01" required class="w-full border rounded px-3 py-2">
        </div>
        
        <div class="md:col-span-2">
          <label class="block text-sm font-medium text-gray-700 mb-2">Observações</label>
          <input type="text" id="split-notes-${splitId}" class="w-full border rounded px-3 py-2">
        </div>
      </div>
    </div>
  `
  
  document.getElementById('splits-container').insertAdjacentHTML('beforeend', splitHtml)
  splits.push(splitId)
}

function removeSplit(splitId) {
  document.getElementById(`split-${splitId}`).remove()
  splits = splits.filter(id => id !== splitId)
}

function updateSplitLabel(splitId) {
  const type = document.getElementById(`split-type-${splitId}`).value
  const label = type === 'PERCENTAGE' ? 'Percentual (%)' : 'Valor Fixo (R$)'
  document.getElementById(`split-label-${splitId}`).textContent = label
}

document.getElementById('invoice-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  
  const formData = {
    company_id: COMPANY_ID,
    vendor_id: parseInt(document.getElementById('vendor_id').value),
    invoice_number: document.getElementById('invoice_number').value,
    invoice_date: document.getElementById('invoice_date').value,
    due_date: document.getElementById('due_date').value,
    amount: parseFloat(document.getElementById('amount').value),
    description: document.getElementById('description').value,
    approval_required: document.getElementById('approval_required').checked,
    splits: []
  }
  
  // Collect splits
  for (const splitId of splits) {
    formData.splits.push({
      cost_center_id: parseInt(document.getElementById(`split-cc-${splitId}`).value),
      account_id: parseInt(document.getElementById(`split-account-${splitId}`).value),
      split_type: document.getElementById(`split-type-${splitId}`).value,
      value: parseFloat(document.getElementById(`split-value-${splitId}`).value),
      notes: document.getElementById(`split-notes-${splitId}`).value
    })
  }
  
  // Validate splits total
  const totalPercentage = formData.splits
    .filter(s => s.split_type === 'PERCENTAGE')
    .reduce((sum, s) => sum + s.value, 0)
  
  if (totalPercentage > 0 && Math.abs(totalPercentage - 100) > 0.01) {
    alert('A soma dos percentuais deve ser 100%')
    return
  }
  
  try {
    await axios.post(`${API_BASE}/invoices`, formData)
    alert('Título criado com sucesso!')
    
    // Reset form
    document.getElementById('invoice-form').reset()
    splits = []
    document.getElementById('splits-container').innerHTML = ''
    
    // Go back to invoices list
    showTab('invoices')
    loadDashboard()
  } catch (error) {
    console.error('Error creating invoice:', error)
    alert('Erro ao criar título: ' + (error.response?.data?.error || error.message))
  }
})

// ============================================
// REPORTS & BI
// ============================================
let cashFlowChart = null
let costCenterChart = null

async function loadReports() {
  await loadCashFlowChart()
  await loadCostCenterChart()
  await loadAgingReport()
}

async function loadCashFlowChart() {
  try {
    const response = await axios.get(`${API_BASE}/reports/cash-flow-projection?company_id=${COMPANY_ID}`)
    const data = response.data
    
    const ctx = document.getElementById('cashFlowChart').getContext('2d')
    
    if (cashFlowChart) cashFlowChart.destroy()
    
    cashFlowChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: data.map(d => formatDate(d.projection_date)),
        datasets: [{
          label: 'Valor Projetado',
          data: data.map(d => d.total_projected),
          borderColor: 'rgb(59, 130, 246)',
          backgroundColor: 'rgba(59, 130, 246, 0.1)',
          tension: 0.4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: true,
        plugins: {
          legend: {
            display: true
          },
          tooltip: {
            callbacks: {
              label: (context) => formatCurrency(context.parsed.y)
            }
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: {
              callback: (value) => formatCurrency(value)
            }
          }
        }
      }
    })
  } catch (error) {
    console.error('Error loading cash flow chart:', error)
  }
}

async function loadCostCenterChart() {
  try {
    const response = await axios.get(`${API_BASE}/reports/cost-center-expenses?company_id=${COMPANY_ID}`)
    const data = response.data
    
    // Group by cost center
    const grouped = data.reduce((acc, item) => {
      if (!acc[item.cost_center_name]) {
        acc[item.cost_center_name] = 0
      }
      acc[item.cost_center_name] += item.total_amount
      return acc
    }, {})
    
    const ctx = document.getElementById('costCenterChart').getContext('2d')
    
    if (costCenterChart) costCenterChart.destroy()
    
    costCenterChart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: Object.keys(grouped),
        datasets: [{
          label: 'Gastos por Centro de Custo',
          data: Object.values(grouped),
          backgroundColor: [
            'rgba(59, 130, 246, 0.8)',
            'rgba(16, 185, 129, 0.8)',
            'rgba(251, 146, 60, 0.8)',
            'rgba(139, 92, 246, 0.8)',
            'rgba(236, 72, 153, 0.8)',
          ]
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: true,
        plugins: {
          legend: {
            display: false
          },
          tooltip: {
            callbacks: {
              label: (context) => formatCurrency(context.parsed.y)
            }
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: {
              callback: (value) => formatCurrency(value)
            }
          }
        }
      }
    })
  } catch (error) {
    console.error('Error loading cost center chart:', error)
  }
}

async function loadAgingReport() {
  try {
    const response = await axios.get(`${API_BASE}/reports/aging?company_id=${COMPANY_ID}`)
    const data = response.data
    
    const tableBody = document.getElementById('aging-table')
    
    if (data.length === 0) {
      tableBody.innerHTML = '<tr><td colspan="6" class="px-4 py-2 text-center text-gray-500">Nenhum título vencido</td></tr>'
      return
    }
    
    tableBody.innerHTML = data.map(item => `
      <tr class="hover:bg-gray-50">
        <td class="px-4 py-2 text-sm">${item.vendor_name}</td>
        <td class="px-4 py-2 text-sm">${item.invoice_number}</td>
        <td class="px-4 py-2 text-sm">${formatDate(item.due_date)}</td>
        <td class="px-4 py-2 text-sm font-semibold">${formatCurrency(item.amount)}</td>
        <td class="px-4 py-2 text-sm text-red-600">${Math.floor(item.days_overdue)} dias</td>
        <td class="px-4 py-2 text-sm">
          ${item.aging_bucket === '1-30_DAYS' ? '<span class="px-2 py-1 text-xs rounded bg-yellow-200">1-30 dias</span>' : ''}
          ${item.aging_bucket === '31-60_DAYS' ? '<span class="px-2 py-1 text-xs rounded bg-orange-200">31-60 dias</span>' : ''}
          ${item.aging_bucket === '61-90_DAYS' ? '<span class="px-2 py-1 text-xs rounded bg-red-200">61-90 dias</span>' : ''}
          ${item.aging_bucket === 'OVER_90_DAYS' ? '<span class="px-2 py-1 text-xs rounded bg-red-600 text-white">+90 dias</span>' : ''}
        </td>
      </tr>
    `).join('')
    
  } catch (error) {
    console.error('Error loading aging report:', error)
  }
}

// ============================================
// CONFIG
// ============================================
async function loadConfig() {
  try {
    // Load cost centers
    const ccResponse = await axios.get(`${API_BASE}/cost-centers?company_id=${COMPANY_ID}`)
    const costCenters = ccResponse.data
    
    const ccList = document.getElementById('cost-centers-list')
    ccList.innerHTML = costCenters.map(cc => `
      <div class="flex items-center justify-between p-2 border-b">
        <div>
          <span class="font-medium">${cc.code}</span> - ${cc.name}
          ${cc.level === 2 ? '<span class="text-xs text-gray-500 ml-2">(Célula)</span>' : ''}
        </div>
        <span class="text-xs text-gray-500">Limite: ${formatCurrency(cc.approval_limit)}</span>
      </div>
    `).join('')
    
    // Load vendors
    const vendorsResponse = await axios.get(`${API_BASE}/vendors?company_id=${COMPANY_ID}`)
    const vendors = vendorsResponse.data
    
    const vendorsList = document.getElementById('vendors-list')
    vendorsList.innerHTML = vendors.map(v => `
      <div class="flex items-center justify-between p-2 border-b">
        <div>
          <span class="font-medium">${v.legal_name}</span>
          <span class="text-xs text-gray-500 block">${v.cnpj_cpf}</span>
        </div>
        <button onclick="viewVendorPerformance(${v.id})" class="text-blue-600 hover:text-blue-800 text-xs">
          <i class="fas fa-chart-line"></i> Performance
        </button>
      </div>
    `).join('')
    
  } catch (error) {
    console.error('Error loading config:', error)
  }
}

async function viewVendorPerformance(vendorId) {
  try {
    const response = await axios.get(`${API_BASE}/vendors/${vendorId}/performance`)
    const data = response.data
    
    alert(`
      Performance do Fornecedor
      
      Total de Notas: ${data.total_invoices || 0}
      Valor Total: ${formatCurrency(data.total_amount)}
      Notas Pagas: ${data.paid_invoices || 0}
      Em Aberto: ${formatCurrency(data.outstanding_amount)}
      Atraso Médio: ${Math.round(data.avg_payment_delay_days || 0)} dias
    `)
  } catch (error) {
    console.error('Error loading vendor performance:', error)
    alert('Erro ao carregar performance do fornecedor')
  }
}

// ============================================
// INITIALIZATION
// ============================================
document.addEventListener('DOMContentLoaded', () => {
  loadDashboard()
  loadInvoices()
})
