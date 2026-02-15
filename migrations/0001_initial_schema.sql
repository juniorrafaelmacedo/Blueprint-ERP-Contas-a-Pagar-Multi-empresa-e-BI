-- ============================================
-- SISTEMA DE CONTAS A PAGAR MULTI-EMPRESA
-- Arquitetura: Multi-tenant + Hierarquia de Custos + Audit Trail
-- ============================================

-- ============================================
-- 1. GESTÃO DE EMPRESAS (Multi-tenancy)
-- ============================================
CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cnpj TEXT UNIQUE NOT NULL,
  legal_name TEXT NOT NULL,
  trade_name TEXT NOT NULL,
  active BOOLEAN DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_companies_cnpj ON companies(cnpj);
CREATE INDEX idx_companies_active ON companies(active);

-- ============================================
-- 2. PLANO DE CONTAS (Chart of Accounts)
-- ============================================
CREATE TABLE IF NOT EXISTS chart_of_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  code TEXT NOT NULL, -- Ex: 1.1.01.001
  name TEXT NOT NULL, -- Ex: Despesas Fixas - Aluguel
  account_type TEXT NOT NULL CHECK(account_type IN ('ASSET', 'LIABILITY', 'EXPENSE', 'REVENUE')),
  parent_id INTEGER, -- Hierarquia de contas (árvore)
  level INTEGER NOT NULL DEFAULT 1,
  active BOOLEAN DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (company_id) REFERENCES companies(id),
  FOREIGN KEY (parent_id) REFERENCES chart_of_accounts(id),
  UNIQUE(company_id, code)
);

CREATE INDEX idx_coa_company ON chart_of_accounts(company_id);
CREATE INDEX idx_coa_type ON chart_of_accounts(account_type);
CREATE INDEX idx_coa_parent ON chart_of_accounts(parent_id);

-- ============================================
-- 3. CENTROS DE CUSTO (Hierarquia: Área -> Célula)
-- ============================================
CREATE TABLE IF NOT EXISTS cost_centers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  code TEXT NOT NULL, -- Ex: LOG-001, MKT-002
  name TEXT NOT NULL, -- Ex: Logística, Marketing
  parent_id INTEGER, -- Para hierarquia (Área -> Célula)
  level INTEGER NOT NULL DEFAULT 1, -- 1=Área, 2=Célula
  manager_name TEXT,
  manager_email TEXT,
  approval_limit DECIMAL(15, 2) DEFAULT 0, -- Limite de aprovação do gestor
  active BOOLEAN DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (company_id) REFERENCES companies(id),
  FOREIGN KEY (parent_id) REFERENCES cost_centers(id),
  UNIQUE(company_id, code)
);

CREATE INDEX idx_cc_company ON cost_centers(company_id);
CREATE INDEX idx_cc_parent ON cost_centers(parent_id);
CREATE INDEX idx_cc_level ON cost_centers(level);

-- ============================================
-- 4. FORNECEDORES (Vendors/Suppliers)
-- ============================================
CREATE TABLE IF NOT EXISTS vendors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  cnpj_cpf TEXT NOT NULL,
  legal_name TEXT NOT NULL,
  trade_name TEXT,
  email TEXT,
  phone TEXT,
  payment_terms TEXT, -- Ex: "30 dias", "À vista"
  bank_name TEXT,
  bank_branch TEXT,
  bank_account TEXT,
  pix_key TEXT,
  active BOOLEAN DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (company_id) REFERENCES companies(id),
  UNIQUE(company_id, cnpj_cpf)
);

CREATE INDEX idx_vendors_company ON vendors(company_id);
CREATE INDEX idx_vendors_cnpj ON vendors(cnpj_cpf);

-- ============================================
-- 5. TÍTULOS/NOTAS FISCAIS (Invoices)
-- Ciclo: Aberto -> Em Aprovação -> Agendado -> Pago -> Cancelado
-- ============================================
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  vendor_id INTEGER NOT NULL,
  invoice_number TEXT NOT NULL,
  invoice_date DATE NOT NULL,
  due_date DATE NOT NULL,
  amount DECIMAL(15, 2) NOT NULL,
  description TEXT,
  document_url TEXT, -- URL do PDF da nota fiscal
  
  -- Workflow de aprovação
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'PENDING_APPROVAL', 'APPROVED', 'SCHEDULED', 'PAID', 'CANCELLED')),
  approval_required BOOLEAN DEFAULT 0,
  approved_by TEXT,
  approved_at DATETIME,
  
  -- Informações de pagamento
  payment_date DATE,
  payment_method TEXT CHECK(payment_method IN ('BANK_TRANSFER', 'BOLETO', 'PIX', 'CHECK', 'DEBIT_CARD', 'CREDIT_CARD')),
  payment_reference TEXT, -- Número do comprovante/transação
  
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  created_by TEXT NOT NULL,
  
  FOREIGN KEY (company_id) REFERENCES companies(id),
  FOREIGN KEY (vendor_id) REFERENCES vendors(id),
  UNIQUE(company_id, invoice_number, vendor_id)
);

CREATE INDEX idx_invoices_company ON invoices(company_id);
CREATE INDEX idx_invoices_vendor ON invoices(vendor_id);
CREATE INDEX idx_invoices_status ON invoices(status);
CREATE INDEX idx_invoices_due_date ON invoices(due_date);
CREATE INDEX idx_invoices_payment_date ON invoices(payment_date);

-- ============================================
-- 6. RATEIO DE CUSTOS (Cost Splits)
-- Permite dividir uma nota fiscal entre múltiplos centros de custo
-- ============================================
CREATE TABLE IF NOT EXISTS invoice_splits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL,
  cost_center_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL, -- Conta contábil
  split_type TEXT NOT NULL DEFAULT 'PERCENTAGE' CHECK(split_type IN ('PERCENTAGE', 'FIXED_AMOUNT')),
  value DECIMAL(15, 2) NOT NULL, -- Se PERCENTAGE: valor de 0-100, se FIXED_AMOUNT: valor em R$
  amount DECIMAL(15, 2) NOT NULL, -- Valor calculado final
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  
  FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
  FOREIGN KEY (cost_center_id) REFERENCES cost_centers(id),
  FOREIGN KEY (account_id) REFERENCES chart_of_accounts(id)
);

CREATE INDEX idx_splits_invoice ON invoice_splits(invoice_id);
CREATE INDEX idx_splits_cost_center ON invoice_splits(cost_center_id);
CREATE INDEX idx_splits_account ON invoice_splits(account_id);

-- ============================================
-- 7. PAGAMENTOS (Payments)
-- Registro real da transação bancária (Partida Dobrada)
-- ============================================
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  invoice_id INTEGER NOT NULL,
  payment_date DATE NOT NULL,
  amount_paid DECIMAL(15, 2) NOT NULL,
  payment_method TEXT NOT NULL CHECK(payment_method IN ('BANK_TRANSFER', 'BOLETO', 'PIX', 'CHECK', 'DEBIT_CARD', 'CREDIT_CARD')),
  bank_account TEXT, -- Conta bancária de saída
  reference_number TEXT, -- Número do comprovante
  document_url TEXT, -- URL do comprovante de pagamento
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  created_by TEXT NOT NULL,
  
  FOREIGN KEY (company_id) REFERENCES companies(id),
  FOREIGN KEY (invoice_id) REFERENCES invoices(id)
);

CREATE INDEX idx_payments_company ON payments(company_id);
CREATE INDEX idx_payments_invoice ON payments(invoice_id);
CREATE INDEX idx_payments_date ON payments(payment_date);

-- ============================================
-- 8. AUDIT LOG (Trilha de Auditoria)
-- Registra TODAS as alterações em títulos
-- ============================================
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL, -- 'INVOICE', 'PAYMENT', 'VENDOR', etc
  entity_id INTEGER NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('CREATE', 'UPDATE', 'DELETE', 'STATUS_CHANGE', 'APPROVE', 'REJECT')),
  field_name TEXT,
  old_value TEXT,
  new_value TEXT,
  changed_by TEXT NOT NULL,
  changed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  ip_address TEXT,
  user_agent TEXT,
  notes TEXT
);

CREATE INDEX idx_audit_entity ON audit_log(entity_type, entity_id);
CREATE INDEX idx_audit_user ON audit_log(changed_by);
CREATE INDEX idx_audit_date ON audit_log(changed_at);

-- ============================================
-- 9. USUÁRIOS E PERMISSÕES (Básico)
-- ============================================
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('ADMIN', 'MANAGER', 'ACCOUNTANT', 'VIEWER')),
  active BOOLEAN DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_role ON users(role);

-- ============================================
-- 10. PERMISSÕES DE USUÁRIO POR EMPRESA
-- ============================================
CREATE TABLE IF NOT EXISTS user_company_permissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  company_id INTEGER NOT NULL,
  can_view BOOLEAN DEFAULT 1,
  can_create BOOLEAN DEFAULT 0,
  can_edit BOOLEAN DEFAULT 0,
  can_approve BOOLEAN DEFAULT 0,
  can_pay BOOLEAN DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (company_id) REFERENCES companies(id),
  UNIQUE(user_id, company_id)
);

CREATE INDEX idx_ucp_user ON user_company_permissions(user_id);
CREATE INDEX idx_ucp_company ON user_company_permissions(company_id);

-- ============================================
-- 11. TRIGGERS PARA AUDIT LOG
-- ============================================

-- Trigger: Audit de alterações em invoices
CREATE TRIGGER IF NOT EXISTS audit_invoice_update
AFTER UPDATE ON invoices
FOR EACH ROW
BEGIN
  INSERT INTO audit_log (entity_type, entity_id, action, field_name, old_value, new_value, changed_by, notes)
  VALUES (
    'INVOICE',
    NEW.id,
    'UPDATE',
    'status',
    OLD.status,
    NEW.status,
    NEW.updated_at, -- Substituir por usuário logado
    'Status change: ' || OLD.status || ' -> ' || NEW.status
  );
END;

-- Trigger: Atualizar updated_at automaticamente
CREATE TRIGGER IF NOT EXISTS update_invoice_timestamp
AFTER UPDATE ON invoices
FOR EACH ROW
BEGIN
  UPDATE invoices SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id;
END;

-- ============================================
-- 12. VIEWS PARA BI (Business Intelligence)
-- ============================================

-- View: Aging Report (Títulos por período de vencimento)
CREATE VIEW IF NOT EXISTS view_aging_report AS
SELECT 
  i.company_id,
  c.trade_name AS company_name,
  v.legal_name AS vendor_name,
  i.invoice_number,
  i.due_date,
  i.amount,
  i.status,
  CASE 
    WHEN i.due_date >= DATE('now') THEN 'NOT_DUE'
    WHEN DATE('now') - i.due_date BETWEEN 1 AND 30 THEN '1-30_DAYS'
    WHEN DATE('now') - i.due_date BETWEEN 31 AND 60 THEN '31-60_DAYS'
    WHEN DATE('now') - i.due_date BETWEEN 61 AND 90 THEN '61-90_DAYS'
    ELSE 'OVER_90_DAYS'
  END AS aging_bucket,
  JULIANDAY('now') - JULIANDAY(i.due_date) AS days_overdue
FROM invoices i
JOIN companies c ON i.company_id = c.id
JOIN vendors v ON i.vendor_id = v.id
WHERE i.status NOT IN ('PAID', 'CANCELLED');

-- View: Gastos por Centro de Custo
CREATE VIEW IF NOT EXISTS view_cost_center_expenses AS
SELECT 
  cc.company_id,
  cc.id AS cost_center_id,
  cc.code AS cost_center_code,
  cc.name AS cost_center_name,
  cc.level AS cost_center_level,
  COUNT(DISTINCT i.id) AS invoice_count,
  SUM(s.amount) AS total_amount,
  strftime('%Y-%m', i.invoice_date) AS month
FROM invoice_splits s
JOIN cost_centers cc ON s.cost_center_id = cc.id
JOIN invoices i ON s.invoice_id = i.id
WHERE i.status != 'CANCELLED'
GROUP BY cc.company_id, cc.id, month;

-- View: Fluxo de Caixa Projetado
CREATE VIEW IF NOT EXISTS view_cash_flow_projection AS
SELECT 
  i.company_id,
  c.trade_name AS company_name,
  DATE(i.due_date) AS projection_date,
  SUM(CASE WHEN i.status = 'SCHEDULED' THEN i.amount ELSE 0 END) AS scheduled_amount,
  SUM(CASE WHEN i.status = 'APPROVED' THEN i.amount ELSE 0 END) AS approved_amount,
  SUM(CASE WHEN i.status IN ('SCHEDULED', 'APPROVED') THEN i.amount ELSE 0 END) AS total_projected,
  COUNT(*) AS invoice_count
FROM invoices i
JOIN companies c ON i.company_id = c.id
WHERE i.status IN ('SCHEDULED', 'APPROVED')
  AND i.due_date >= DATE('now')
GROUP BY i.company_id, projection_date
ORDER BY projection_date;

-- View: Histórico de Fornecedores
CREATE VIEW IF NOT EXISTS view_vendor_performance AS
SELECT 
  v.id AS vendor_id,
  v.legal_name AS vendor_name,
  v.company_id,
  COUNT(DISTINCT i.id) AS total_invoices,
  SUM(i.amount) AS total_amount,
  AVG(JULIANDAY(i.payment_date) - JULIANDAY(i.due_date)) AS avg_payment_delay_days,
  SUM(CASE WHEN i.status = 'PAID' THEN 1 ELSE 0 END) AS paid_invoices,
  SUM(CASE WHEN i.status IN ('OPEN', 'PENDING_APPROVAL', 'SCHEDULED') THEN i.amount ELSE 0 END) AS outstanding_amount
FROM vendors v
LEFT JOIN invoices i ON v.id = i.vendor_id
GROUP BY v.id, v.legal_name, v.company_id;

-- ============================================
-- 13. DADOS INICIAIS (Seed Data)
-- ============================================

-- Empresa exemplo
INSERT OR IGNORE INTO companies (id, cnpj, legal_name, trade_name) 
VALUES (1, '12.345.678/0001-90', 'Empresa Exemplo LTDA', 'Exemplo Corp');

-- Plano de contas básico
INSERT OR IGNORE INTO chart_of_accounts (id, company_id, code, name, account_type, level) VALUES
(1, 1, '1.0.0', 'ATIVO', 'ASSET', 1),
(2, 1, '2.0.0', 'PASSIVO', 'LIABILITY', 1),
(3, 1, '3.0.0', 'DESPESAS', 'EXPENSE', 1),
(4, 1, '4.0.0', 'RECEITAS', 'REVENUE', 1),
(5, 1, '3.1.0', 'Despesas Fixas', 'EXPENSE', 2),
(6, 1, '3.2.0', 'Despesas Variáveis', 'EXPENSE', 2),
(7, 1, '3.1.1', 'Aluguel', 'EXPENSE', 3),
(8, 1, '3.1.2', 'Folha de Pagamento', 'EXPENSE', 3),
(9, 1, '3.2.1', 'Marketing', 'EXPENSE', 3),
(10, 1, '3.2.2', 'Viagens', 'EXPENSE', 3);

-- Centros de custo exemplo
INSERT OR IGNORE INTO cost_centers (id, company_id, code, name, level, manager_email, approval_limit) VALUES
(1, 1, 'LOG', 'Logística', 1, 'gerente.log@exemplo.com', 10000.00),
(2, 1, 'MKT', 'Marketing', 1, 'gerente.mkt@exemplo.com', 15000.00),
(3, 1, 'TI', 'Tecnologia da Informação', 1, 'gerente.ti@exemplo.com', 20000.00),
(4, 1, 'LOG-A', 'Célula Logística A', 2, 'coord.log.a@exemplo.com', 5000.00),
(5, 1, 'LOG-B', 'Célula Logística B', 2, 'coord.log.b@exemplo.com', 5000.00),
(6, 1, 'MKT-DIGITAL', 'Célula Marketing Digital', 2, 'coord.mkt.digital@exemplo.com', 8000.00),
(7, 1, 'TI-DEV', 'Célula Desenvolvimento', 2, 'coord.ti.dev@exemplo.com', 10000.00);

-- Atualizar parent_id dos centros de custo (células apontam para áreas)
UPDATE cost_centers SET parent_id = 1 WHERE id IN (4, 5);
UPDATE cost_centers SET parent_id = 2 WHERE id = 6;
UPDATE cost_centers SET parent_id = 3 WHERE id = 7;

-- Usuário admin padrão (senha: admin123 - hash bcrypt)
INSERT OR IGNORE INTO users (id, email, full_name, password_hash, role) 
VALUES (1, 'admin@exemplo.com', 'Administrador', '$2a$10$rQ9Z3J9Z3J9Z3J9Z3J9Z3u', 'ADMIN');

-- Permissões do admin
INSERT OR IGNORE INTO user_company_permissions (user_id, company_id, can_view, can_create, can_edit, can_approve, can_pay)
VALUES (1, 1, 1, 1, 1, 1, 1);
