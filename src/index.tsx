import { Hono } from 'hono'
import { cors } from 'hono/cors'

// Types
type Bindings = {
  DB: D1Database
}

type Variables = {
  user: {
    id: number
    email: string
    role: string
  }
}

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>()

// Middleware
app.use('/api/*', cors())

// ============================================
// AUDIT LOG HELPER
// ============================================
async function logAudit(
  db: D1Database,
  entityType: string,
  entityId: number,
  action: string,
  changedBy: string,
  oldValue?: string,
  newValue?: string,
  fieldName?: string
) {
  await db.prepare(`
    INSERT INTO audit_log (entity_type, entity_id, action, field_name, old_value, new_value, changed_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(entityType, entityId, action, fieldName, oldValue, newValue, changedBy).run()
}

// ============================================
// 1. API - EMPRESAS (Companies)
// ============================================
app.get('/api/companies', async (c) => {
  const { results } = await c.env.DB.prepare(`
    SELECT * FROM companies WHERE active = 1 ORDER BY trade_name
  `).all()
  return c.json(results)
})

app.get('/api/companies/:id', async (c) => {
  const id = c.req.param('id')
  const company = await c.env.DB.prepare(`
    SELECT * FROM companies WHERE id = ?
  `).bind(id).first()
  
  if (!company) return c.json({ error: 'Company not found' }, 404)
  return c.json(company)
})

app.post('/api/companies', async (c) => {
  const body = await c.req.json()
  const { cnpj, legal_name, trade_name } = body
  
  const result = await c.env.DB.prepare(`
    INSERT INTO companies (cnpj, legal_name, trade_name)
    VALUES (?, ?, ?)
  `).bind(cnpj, legal_name, trade_name).run()
  
  await logAudit(c.env.DB, 'COMPANY', result.meta.last_row_id, 'CREATE', 'admin@exemplo.com')
  
  return c.json({ id: result.meta.last_row_id, cnpj, legal_name, trade_name }, 201)
})

app.put('/api/companies/:id', async (c) => {
  const id = c.req.param('id')
  const body = await c.req.json()
  const { cnpj, legal_name, trade_name, active } = body
  
  await c.env.DB.prepare(`
    UPDATE companies 
    SET cnpj = ?, legal_name = ?, trade_name = ?, active = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).bind(cnpj, legal_name, trade_name, active ? 1 : 0, id).run()
  
  await logAudit(c.env.DB, 'COMPANY', Number(id), 'UPDATE', 'admin@exemplo.com')
  
  return c.json({ success: true })
})

// ============================================
// 2. API - CENTROS DE CUSTO (Cost Centers)
// ============================================
app.get('/api/cost-centers', async (c) => {
  const companyId = c.req.query('company_id')
  
  const { results } = await c.env.DB.prepare(`
    SELECT 
      cc.*,
      parent.name as parent_name
    FROM cost_centers cc
    LEFT JOIN cost_centers parent ON cc.parent_id = parent.id
    WHERE cc.company_id = ? AND cc.active = 1
    ORDER BY cc.level, cc.code
  `).bind(companyId).all()
  
  return c.json(results)
})

app.post('/api/cost-centers', async (c) => {
  const body = await c.req.json()
  const { company_id, code, name, parent_id, level, manager_name, manager_email, approval_limit } = body
  
  const result = await c.env.DB.prepare(`
    INSERT INTO cost_centers (company_id, code, name, parent_id, level, manager_name, manager_email, approval_limit)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(company_id, code, name, parent_id, level, manager_name, manager_email, approval_limit).run()
  
  await logAudit(c.env.DB, 'COST_CENTER', result.meta.last_row_id, 'CREATE', 'admin@exemplo.com')
  
  return c.json({ id: result.meta.last_row_id, ...body }, 201)
})

// ============================================
// 3. API - FORNECEDORES (Vendors)
// ============================================
app.get('/api/vendors', async (c) => {
  const companyId = c.req.query('company_id')
  
  const { results } = await c.env.DB.prepare(`
    SELECT * FROM vendors WHERE company_id = ? AND active = 1 ORDER BY legal_name
  `).bind(companyId).all()
  
  return c.json(results)
})

app.post('/api/vendors', async (c) => {
  const body = await c.req.json()
  const { company_id, cnpj_cpf, legal_name, trade_name, email, phone, payment_terms, bank_name, bank_branch, bank_account, pix_key } = body
  
  const result = await c.env.DB.prepare(`
    INSERT INTO vendors (company_id, cnpj_cpf, legal_name, trade_name, email, phone, payment_terms, bank_name, bank_branch, bank_account, pix_key)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(company_id, cnpj_cpf, legal_name, trade_name, email, phone, payment_terms, bank_name, bank_branch, bank_account, pix_key).run()
  
  await logAudit(c.env.DB, 'VENDOR', result.meta.last_row_id, 'CREATE', 'admin@exemplo.com')
  
  return c.json({ id: result.meta.last_row_id, ...body }, 201)
})

app.get('/api/vendors/:id/performance', async (c) => {
  const id = c.req.param('id')
  
  const performance = await c.env.DB.prepare(`
    SELECT * FROM view_vendor_performance WHERE vendor_id = ?
  `).bind(id).first()
  
  return c.json(performance)
})

// ============================================
// 4. API - PLANO DE CONTAS (Chart of Accounts)
// ============================================
app.get('/api/chart-of-accounts', async (c) => {
  const companyId = c.req.query('company_id')
  
  const { results } = await c.env.DB.prepare(`
    SELECT 
      coa.*,
      parent.name as parent_name
    FROM chart_of_accounts coa
    LEFT JOIN chart_of_accounts parent ON coa.parent_id = parent.id
    WHERE coa.company_id = ? AND coa.active = 1
    ORDER BY coa.code
  `).bind(companyId).all()
  
  return c.json(results)
})

app.post('/api/chart-of-accounts', async (c) => {
  const body = await c.req.json()
  const { company_id, code, name, account_type, parent_id, level } = body
  
  const result = await c.env.DB.prepare(`
    INSERT INTO chart_of_accounts (company_id, code, name, account_type, parent_id, level)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(company_id, code, name, account_type, parent_id, level).run()
  
  return c.json({ id: result.meta.last_row_id, ...body }, 201)
})

// ============================================
// 5. API - TÍTULOS/NOTAS FISCAIS (Invoices)
// ============================================
app.get('/api/invoices', async (c) => {
  const companyId = c.req.query('company_id')
  const status = c.req.query('status')
  
  let query = `
    SELECT 
      i.*,
      v.legal_name as vendor_name,
      v.cnpj_cpf as vendor_cnpj
    FROM invoices i
    JOIN vendors v ON i.vendor_id = v.id
    WHERE i.company_id = ?
  `
  const params: any[] = [companyId]
  
  if (status) {
    query += ` AND i.status = ?`
    params.push(status)
  }
  
  query += ` ORDER BY i.due_date DESC`
  
  const { results } = await c.env.DB.prepare(query).bind(...params).all()
  return c.json(results)
})

app.get('/api/invoices/:id', async (c) => {
  const id = c.req.param('id')
  
  // Get invoice with vendor info
  const invoice = await c.env.DB.prepare(`
    SELECT 
      i.*,
      v.legal_name as vendor_name,
      v.cnpj_cpf as vendor_cnpj,
      v.pix_key as vendor_pix
    FROM invoices i
    JOIN vendors v ON i.vendor_id = v.id
    WHERE i.id = ?
  `).bind(id).first()
  
  if (!invoice) return c.json({ error: 'Invoice not found' }, 404)
  
  // Get splits
  const { results: splits } = await c.env.DB.prepare(`
    SELECT 
      s.*,
      cc.name as cost_center_name,
      cc.code as cost_center_code,
      coa.name as account_name,
      coa.code as account_code
    FROM invoice_splits s
    JOIN cost_centers cc ON s.cost_center_id = cc.id
    JOIN chart_of_accounts coa ON s.account_id = coa.id
    WHERE s.invoice_id = ?
  `).bind(id).all()
  
  return c.json({ ...invoice, splits })
})

app.post('/api/invoices', async (c) => {
  const body = await c.req.json()
  const { 
    company_id, vendor_id, invoice_number, invoice_date, due_date, 
    amount, description, approval_required, splits 
  } = body
  
  // Insert invoice
  const result = await c.env.DB.prepare(`
    INSERT INTO invoices (
      company_id, vendor_id, invoice_number, invoice_date, due_date, 
      amount, description, approval_required, status, created_by
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    company_id, vendor_id, invoice_number, invoice_date, due_date,
    amount, description, approval_required ? 1 : 0, 
    approval_required ? 'PENDING_APPROVAL' : 'OPEN',
    'admin@exemplo.com'
  ).run()
  
  const invoiceId = result.meta.last_row_id
  
  // Insert splits
  if (splits && splits.length > 0) {
    for (const split of splits) {
      let splitAmount = split.amount
      if (split.split_type === 'PERCENTAGE') {
        splitAmount = (amount * split.value) / 100
      }
      
      await c.env.DB.prepare(`
        INSERT INTO invoice_splits (invoice_id, cost_center_id, account_id, split_type, value, amount)
        VALUES (?, ?, ?, ?, ?, ?)
      `).bind(invoiceId, split.cost_center_id, split.account_id, split.split_type, split.value, splitAmount).run()
    }
  }
  
  await logAudit(c.env.DB, 'INVOICE', invoiceId, 'CREATE', 'admin@exemplo.com')
  
  return c.json({ id: invoiceId, ...body }, 201)
})

app.put('/api/invoices/:id', async (c) => {
  const id = c.req.param('id')
  const body = await c.req.json()
  const { vendor_id, invoice_number, invoice_date, due_date, amount, description } = body
  
  // Get old data for audit
  const oldInvoice = await c.env.DB.prepare(`SELECT * FROM invoices WHERE id = ?`).bind(id).first()
  
  await c.env.DB.prepare(`
    UPDATE invoices 
    SET vendor_id = ?, invoice_number = ?, invoice_date = ?, due_date = ?, amount = ?, description = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).bind(vendor_id, invoice_number, invoice_date, due_date, amount, description, id).run()
  
  await logAudit(c.env.DB, 'INVOICE', Number(id), 'UPDATE', 'admin@exemplo.com', JSON.stringify(oldInvoice), JSON.stringify(body))
  
  return c.json({ success: true })
})

// ============================================
// 6. API - WORKFLOW DE APROVAÇÃO
// ============================================
app.post('/api/invoices/:id/approve', async (c) => {
  const id = c.req.param('id')
  const body = await c.req.json()
  const { approved_by } = body
  
  await c.env.DB.prepare(`
    UPDATE invoices 
    SET status = 'APPROVED', approved_by = ?, approved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).bind(approved_by, id).run()
  
  await logAudit(c.env.DB, 'INVOICE', Number(id), 'APPROVE', approved_by, 'PENDING_APPROVAL', 'APPROVED', 'status')
  
  return c.json({ success: true, message: 'Invoice approved' })
})

app.post('/api/invoices/:id/reject', async (c) => {
  const id = c.req.param('id')
  const body = await c.req.json()
  const { rejected_by, notes } = body
  
  await c.env.DB.prepare(`
    UPDATE invoices 
    SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).bind(id).run()
  
  await logAudit(c.env.DB, 'INVOICE', Number(id), 'REJECT', rejected_by, 'PENDING_APPROVAL', 'CANCELLED', 'status')
  
  return c.json({ success: true, message: 'Invoice rejected' })
})

app.post('/api/invoices/:id/schedule', async (c) => {
  const id = c.req.param('id')
  
  await c.env.DB.prepare(`
    UPDATE invoices 
    SET status = 'SCHEDULED', updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND status = 'APPROVED'
  `).bind(id).run()
  
  await logAudit(c.env.DB, 'INVOICE', Number(id), 'STATUS_CHANGE', 'admin@exemplo.com', 'APPROVED', 'SCHEDULED', 'status')
  
  return c.json({ success: true, message: 'Invoice scheduled' })
})

// ============================================
// 7. API - PAGAMENTOS (Payments)
// ============================================
app.post('/api/payments', async (c) => {
  const body = await c.req.json()
  const { company_id, invoice_id, payment_date, amount_paid, payment_method, reference_number, notes } = body
  
  // Insert payment
  const result = await c.env.DB.prepare(`
    INSERT INTO payments (company_id, invoice_id, payment_date, amount_paid, payment_method, reference_number, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(company_id, invoice_id, payment_date, amount_paid, payment_method, reference_number, notes, 'admin@exemplo.com').run()
  
  // Update invoice status to PAID
  await c.env.DB.prepare(`
    UPDATE invoices 
    SET status = 'PAID', payment_date = ?, payment_method = ?, payment_reference = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).bind(payment_date, payment_method, reference_number, invoice_id).run()
  
  await logAudit(c.env.DB, 'PAYMENT', result.meta.last_row_id, 'CREATE', 'admin@exemplo.com')
  await logAudit(c.env.DB, 'INVOICE', invoice_id, 'STATUS_CHANGE', 'admin@exemplo.com', 'SCHEDULED', 'PAID', 'status')
  
  return c.json({ id: result.meta.last_row_id, success: true }, 201)
})

app.get('/api/payments', async (c) => {
  const companyId = c.req.query('company_id')
  
  const { results } = await c.env.DB.prepare(`
    SELECT 
      p.*,
      i.invoice_number,
      v.legal_name as vendor_name
    FROM payments p
    JOIN invoices i ON p.invoice_id = i.id
    JOIN vendors v ON i.vendor_id = v.id
    WHERE p.company_id = ?
    ORDER BY p.payment_date DESC
  `).bind(companyId).all()
  
  return c.json(results)
})

// ============================================
// 8. API - BUSINESS INTELLIGENCE (BI)
// ============================================

// Aging Report
app.get('/api/reports/aging', async (c) => {
  const companyId = c.req.query('company_id')
  
  const { results } = await c.env.DB.prepare(`
    SELECT * FROM view_aging_report WHERE company_id = ? ORDER BY days_overdue DESC
  `).bind(companyId).all()
  
  return c.json(results)
})

// Gastos por Centro de Custo
app.get('/api/reports/cost-center-expenses', async (c) => {
  const companyId = c.req.query('company_id')
  const month = c.req.query('month') // Format: YYYY-MM
  
  let query = `SELECT * FROM view_cost_center_expenses WHERE company_id = ?`
  const params: any[] = [companyId]
  
  if (month) {
    query += ` AND month = ?`
    params.push(month)
  }
  
  query += ` ORDER BY total_amount DESC`
  
  const { results } = await c.env.DB.prepare(query).bind(...params).all()
  return c.json(results)
})

// Fluxo de Caixa Projetado
app.get('/api/reports/cash-flow-projection', async (c) => {
  const companyId = c.req.query('company_id')
  
  const { results } = await c.env.DB.prepare(`
    SELECT * FROM view_cash_flow_projection WHERE company_id = ? ORDER BY projection_date
  `).bind(companyId).all()
  
  return c.json(results)
})

// Dashboard Summary
app.get('/api/reports/dashboard', async (c) => {
  const companyId = c.req.query('company_id')
  
  // Total de títulos abertos
  const openInvoices = await c.env.DB.prepare(`
    SELECT COUNT(*) as count, SUM(amount) as total
    FROM invoices 
    WHERE company_id = ? AND status IN ('OPEN', 'PENDING_APPROVAL', 'APPROVED', 'SCHEDULED')
  `).bind(companyId).first()
  
  // Títulos vencidos
  const overdueInvoices = await c.env.DB.prepare(`
    SELECT COUNT(*) as count, SUM(amount) as total
    FROM invoices 
    WHERE company_id = ? AND status NOT IN ('PAID', 'CANCELLED') AND due_date < DATE('now')
  `).bind(companyId).first()
  
  // Total pago no mês
  const paidThisMonth = await c.env.DB.prepare(`
    SELECT COUNT(*) as count, SUM(amount_paid) as total
    FROM payments 
    WHERE company_id = ? AND strftime('%Y-%m', payment_date) = strftime('%Y-%m', 'now')
  `).bind(companyId).first()
  
  // Próximos 30 dias
  const next30Days = await c.env.DB.prepare(`
    SELECT COUNT(*) as count, SUM(amount) as total
    FROM invoices 
    WHERE company_id = ? 
      AND status IN ('APPROVED', 'SCHEDULED')
      AND due_date BETWEEN DATE('now') AND DATE('now', '+30 days')
  `).bind(companyId).first()
  
  return c.json({
    open_invoices: openInvoices,
    overdue_invoices: overdueInvoices,
    paid_this_month: paidThisMonth,
    next_30_days: next30Days
  })
})

// ============================================
// 9. API - AUDIT LOG
// ============================================
app.get('/api/audit-log', async (c) => {
  const entityType = c.req.query('entity_type')
  const entityId = c.req.query('entity_id')
  
  let query = `SELECT * FROM audit_log WHERE 1=1`
  const params: any[] = []
  
  if (entityType) {
    query += ` AND entity_type = ?`
    params.push(entityType)
  }
  
  if (entityId) {
    query += ` AND entity_id = ?`
    params.push(entityId)
  }
  
  query += ` ORDER BY changed_at DESC LIMIT 100`
  
  const { results } = await c.env.DB.prepare(query).bind(...params).all()
  return c.json(results)
})

// ============================================
// 10. PÁGINA INICIAL (Frontend)
// ============================================
app.get('/', (c) => {
  return c.html(`
    <!DOCTYPE html>
    <html lang="pt-BR">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Sistema de Contas a Pagar - ERP Multi-empresa</title>
        <script src="https://cdn.tailwindcss.com"></script>
        <link href="https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/css/all.min.css" rel="stylesheet">
        <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
    </head>
    <body class="bg-gray-50">
        <!-- Navigation -->
        <nav class="bg-blue-600 text-white shadow-lg">
            <div class="max-w-7xl mx-auto px-4 py-4">
                <div class="flex items-center justify-between">
                    <div class="flex items-center space-x-2">
                        <i class="fas fa-file-invoice-dollar text-2xl"></i>
                        <h1 class="text-xl font-bold">Sistema de Contas a Pagar</h1>
                    </div>
                    <div class="flex items-center space-x-4">
                        <span class="text-sm">Empresa Exemplo LTDA</span>
                        <i class="fas fa-user-circle text-2xl"></i>
                    </div>
                </div>
            </div>
        </nav>

        <!-- Main Content -->
        <div class="max-w-7xl mx-auto px-4 py-8">
            <!-- Dashboard Cards -->
            <div id="dashboard" class="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
                <div class="bg-white rounded-lg shadow p-6">
                    <div class="flex items-center justify-between">
                        <div>
                            <p class="text-gray-500 text-sm">Títulos em Aberto</p>
                            <p class="text-2xl font-bold text-blue-600" id="open-count">0</p>
                            <p class="text-sm text-gray-600" id="open-total">R$ 0,00</p>
                        </div>
                        <i class="fas fa-clock text-3xl text-blue-500"></i>
                    </div>
                </div>

                <div class="bg-white rounded-lg shadow p-6">
                    <div class="flex items-center justify-between">
                        <div>
                            <p class="text-gray-500 text-sm">Títulos Vencidos</p>
                            <p class="text-2xl font-bold text-red-600" id="overdue-count">0</p>
                            <p class="text-sm text-gray-600" id="overdue-total">R$ 0,00</p>
                        </div>
                        <i class="fas fa-exclamation-triangle text-3xl text-red-500"></i>
                    </div>
                </div>

                <div class="bg-white rounded-lg shadow p-6">
                    <div class="flex items-center justify-between">
                        <div>
                            <p class="text-gray-500 text-sm">Pago Este Mês</p>
                            <p class="text-2xl font-bold text-green-600" id="paid-count">0</p>
                            <p class="text-sm text-gray-600" id="paid-total">R$ 0,00</p>
                        </div>
                        <i class="fas fa-check-circle text-3xl text-green-500"></i>
                    </div>
                </div>

                <div class="bg-white rounded-lg shadow p-6">
                    <div class="flex items-center justify-between">
                        <div>
                            <p class="text-gray-500 text-sm">Próximos 30 Dias</p>
                            <p class="text-2xl font-bold text-orange-600" id="next30-count">0</p>
                            <p class="text-sm text-gray-600" id="next30-total">R$ 0,00</p>
                        </div>
                        <i class="fas fa-calendar-alt text-3xl text-orange-500"></i>
                    </div>
                </div>
            </div>

            <!-- Tabs -->
            <div class="bg-white rounded-lg shadow mb-8">
                <div class="border-b border-gray-200">
                    <nav class="flex -mb-px">
                        <button onclick="showTab('invoices')" id="tab-invoices" class="tab-button active px-6 py-3 border-b-2 border-blue-500 text-blue-600 font-medium">
                            <i class="fas fa-file-invoice mr-2"></i>Títulos
                        </button>
                        <button onclick="showTab('create')" id="tab-create" class="tab-button px-6 py-3 border-b-2 border-transparent text-gray-500 hover:text-gray-700">
                            <i class="fas fa-plus mr-2"></i>Novo Título
                        </button>
                        <button onclick="showTab('reports')" id="tab-reports" class="tab-button px-6 py-3 border-b-2 border-transparent text-gray-500 hover:text-gray-700">
                            <i class="fas fa-chart-bar mr-2"></i>Relatórios
                        </button>
                        <button onclick="showTab('config')" id="tab-config" class="tab-button px-6 py-3 border-b-2 border-transparent text-gray-500 hover:text-gray-700">
                            <i class="fas fa-cog mr-2"></i>Configurações
                        </button>
                    </nav>
                </div>

                <!-- Tab Content: Invoices List -->
                <div id="content-invoices" class="tab-content p-6">
                    <div class="flex items-center justify-between mb-4">
                        <h2 class="text-xl font-bold">Lista de Títulos</h2>
                        <div class="flex space-x-2">
                            <select id="filter-status" onchange="loadInvoices()" class="border rounded px-3 py-2">
                                <option value="">Todos os Status</option>
                                <option value="OPEN">Aberto</option>
                                <option value="PENDING_APPROVAL">Em Aprovação</option>
                                <option value="APPROVED">Aprovado</option>
                                <option value="SCHEDULED">Agendado</option>
                                <option value="PAID">Pago</option>
                                <option value="CANCELLED">Cancelado</option>
                            </select>
                        </div>
                    </div>
                    
                    <div class="overflow-x-auto">
                        <table class="min-w-full divide-y divide-gray-200">
                            <thead class="bg-gray-50">
                                <tr>
                                    <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Número</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Fornecedor</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Vencimento</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Valor</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Ações</th>
                                </tr>
                            </thead>
                            <tbody id="invoices-table" class="bg-white divide-y divide-gray-200">
                                <tr>
                                    <td colspan="6" class="px-6 py-4 text-center text-gray-500">Carregando...</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>

                <!-- Tab Content: Create Invoice -->
                <div id="content-create" class="tab-content hidden p-6">
                    <h2 class="text-xl font-bold mb-6">Novo Lançamento de Título</h2>
                    
                    <form id="invoice-form" class="space-y-6">
                        <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div>
                                <label class="block text-sm font-medium text-gray-700 mb-2">Fornecedor *</label>
                                <select id="vendor_id" required class="w-full border rounded px-3 py-2">
                                    <option value="">Selecione um fornecedor</option>
                                </select>
                            </div>
                            
                            <div>
                                <label class="block text-sm font-medium text-gray-700 mb-2">Número da NF *</label>
                                <input type="text" id="invoice_number" required class="w-full border rounded px-3 py-2">
                            </div>
                            
                            <div>
                                <label class="block text-sm font-medium text-gray-700 mb-2">Data da Nota *</label>
                                <input type="date" id="invoice_date" required class="w-full border rounded px-3 py-2">
                            </div>
                            
                            <div>
                                <label class="block text-sm font-medium text-gray-700 mb-2">Data de Vencimento *</label>
                                <input type="date" id="due_date" required class="w-full border rounded px-3 py-2">
                            </div>
                            
                            <div>
                                <label class="block text-sm font-medium text-gray-700 mb-2">Valor Total *</label>
                                <input type="number" id="amount" step="0.01" required class="w-full border rounded px-3 py-2">
                            </div>
                            
                            <div>
                                <label class="block text-sm font-medium text-gray-700 mb-2">
                                    <input type="checkbox" id="approval_required" class="mr-2">
                                    Requer Aprovação
                                </label>
                            </div>
                        </div>
                        
                        <div>
                            <label class="block text-sm font-medium text-gray-700 mb-2">Descrição</label>
                            <textarea id="description" rows="3" class="w-full border rounded px-3 py-2"></textarea>
                        </div>
                        
                        <!-- Rateio Section -->
                        <div class="border-t pt-6">
                            <div class="flex items-center justify-between mb-4">
                                <h3 class="text-lg font-bold">Rateio de Custos</h3>
                                <button type="button" onclick="addSplit()" class="bg-green-500 text-white px-4 py-2 rounded hover:bg-green-600">
                                    <i class="fas fa-plus mr-2"></i>Adicionar Rateio
                                </button>
                            </div>
                            
                            <div id="splits-container" class="space-y-4">
                                <!-- Splits will be added here dynamically -->
                            </div>
                        </div>
                        
                        <div class="flex space-x-4">
                            <button type="submit" class="bg-blue-600 text-white px-6 py-2 rounded hover:bg-blue-700">
                                <i class="fas fa-save mr-2"></i>Salvar Título
                            </button>
                            <button type="button" onclick="showTab('invoices')" class="bg-gray-300 text-gray-700 px-6 py-2 rounded hover:bg-gray-400">
                                Cancelar
                            </button>
                        </div>
                    </form>
                </div>

                <!-- Tab Content: Reports -->
                <div id="content-reports" class="tab-content hidden p-6">
                    <h2 class="text-xl font-bold mb-6">Relatórios de Business Intelligence</h2>
                    
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div class="bg-white border rounded-lg p-4">
                            <h3 class="font-bold mb-4">Fluxo de Caixa Projetado (30 dias)</h3>
                            <canvas id="cashFlowChart"></canvas>
                        </div>
                        
                        <div class="bg-white border rounded-lg p-4">
                            <h3 class="font-bold mb-4">Gastos por Centro de Custo</h3>
                            <canvas id="costCenterChart"></canvas>
                        </div>
                        
                        <div class="bg-white border rounded-lg p-4 md:col-span-2">
                            <h3 class="font-bold mb-4">Aging Report - Títulos Vencidos</h3>
                            <div id="aging-report" class="overflow-x-auto">
                                <table class="min-w-full divide-y divide-gray-200">
                                    <thead class="bg-gray-50">
                                        <tr>
                                            <th class="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Fornecedor</th>
                                            <th class="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">NF</th>
                                            <th class="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Vencimento</th>
                                            <th class="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Valor</th>
                                            <th class="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Dias em Atraso</th>
                                            <th class="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Faixa</th>
                                        </tr>
                                    </thead>
                                    <tbody id="aging-table" class="bg-white divide-y divide-gray-200">
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Tab Content: Config -->
                <div id="content-config" class="tab-content hidden p-6">
                    <h2 class="text-xl font-bold mb-6">Configurações</h2>
                    
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div class="border rounded-lg p-4">
                            <h3 class="font-bold mb-4">Centros de Custo</h3>
                            <div id="cost-centers-list" class="space-y-2 text-sm">
                                <!-- Will be loaded dynamically -->
                            </div>
                        </div>
                        
                        <div class="border rounded-lg p-4">
                            <h3 class="font-bold mb-4">Fornecedores</h3>
                            <div id="vendors-list" class="space-y-2 text-sm">
                                <!-- Will be loaded dynamically -->
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <script src="https://cdn.jsdelivr.net/npm/axios@1.6.0/dist/axios.min.js"></script>
        <script>
          // Simplified inline version - full version in public/app.js
          const API_BASE = '/api';
          const COMPANY_ID = 1;
          
          function formatCurrency(value) {
            return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);
          }
          
          async function loadDashboard() {
            try {
              const response = await axios.get(\`\${API_BASE}/reports/dashboard?company_id=\${COMPANY_ID}\`);
              const data = response.data;
              document.getElementById('open-count').textContent = data.open_invoices.count || 0;
              document.getElementById('open-total').textContent = formatCurrency(data.open_invoices.total);
              document.getElementById('overdue-count').textContent = data.overdue_invoices.count || 0;
              document.getElementById('overdue-total').textContent = formatCurrency(data.overdue_invoices.total);
              document.getElementById('paid-count').textContent = data.paid_this_month.count || 0;
              document.getElementById('paid-total').textContent = formatCurrency(data.paid_this_month.total);
              document.getElementById('next30-count').textContent = data.next_30_days.count || 0;
              document.getElementById('next30-total').textContent = formatCurrency(data.next_30_days.total);
            } catch (error) {
              console.error('Error loading dashboard:', error);
            }
          }
          
          async function loadInvoices() {
            try {
              const response = await axios.get(\`\${API_BASE}/invoices?company_id=\${COMPANY_ID}\`);
              const invoices = response.data;
              const tableBody = document.getElementById('invoices-table');
              
              if (invoices.length === 0) {
                tableBody.innerHTML = '<tr><td colspan="6" class="px-6 py-4 text-center text-gray-500">Nenhum título encontrado</td></tr>';
                return;
              }
              
              tableBody.innerHTML = invoices.map(inv => \`
                <tr class="hover:bg-gray-50">
                  <td class="px-6 py-4 text-sm">\${inv.invoice_number}</td>
                  <td class="px-6 py-4 text-sm">\${inv.vendor_name}</td>
                  <td class="px-6 py-4 text-sm">\${new Date(inv.due_date).toLocaleDateString('pt-BR')}</td>
                  <td class="px-6 py-4 text-sm font-semibold">\${formatCurrency(inv.amount)}</td>
                  <td class="px-6 py-4 text-sm"><span class="px-2 py-1 text-xs rounded bg-gray-200">\${inv.status}</span></td>
                  <td class="px-6 py-4 text-sm">
                    <button onclick="alert('Visualizar ID: ' + \${inv.id})" class="text-blue-600 hover:text-blue-800">
                      <i class="fas fa-eye"></i>
                    </button>
                  </td>
                </tr>
              \`).join('');
            } catch (error) {
              console.error('Error loading invoices:', error);
            }
          }
          
          function showTab(tabName) {
            document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
            document.querySelectorAll('.tab-button').forEach(el => {
              el.classList.remove('active', 'border-blue-500', 'text-blue-600');
              el.classList.add('border-transparent', 'text-gray-500');
            });
            
            document.getElementById(\`content-\${tabName}\`).classList.remove('hidden');
            const activeTab = document.getElementById(\`tab-\${tabName}\`);
            activeTab.classList.add('active', 'border-blue-500', 'text-blue-600');
            activeTab.classList.remove('border-transparent', 'text-gray-500');
            
            if (tabName === 'invoices') loadInvoices();
          }
          
          document.addEventListener('DOMContentLoaded', () => {
            loadDashboard();
            loadInvoices();
          });
        </script>
    </body>
    </html>
  `)
})

export default app
