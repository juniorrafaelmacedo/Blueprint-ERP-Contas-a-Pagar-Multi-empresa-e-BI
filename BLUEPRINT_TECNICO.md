# 📘 Blueprint Técnico Detalhado - Sistema ERP Contas a Pagar

## 🎯 Visão Geral da Arquitetura

### Princípios de Design
1. **Multi-tenancy**: Uma instância serve múltiplas empresas com isolamento de dados
2. **Partida Dobrada**: Todo pagamento afeta dois lados (saída de caixa + baixa de passivo)
3. **Imutabilidade de Auditoria**: Logs não podem ser alterados, apenas adicionados
4. **Hierarquia Dimensional**: Empresa → Área → Célula → Conta Contábil

---

## 📊 Schema SQL Completo

### 1. Tabela: `companies` (Multi-tenancy)
```sql
CREATE TABLE companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cnpj TEXT UNIQUE NOT NULL,
  legal_name TEXT NOT NULL,
  trade_name TEXT NOT NULL,
  active BOOLEAN DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

**Índices:**
- `idx_companies_cnpj` em `cnpj`
- `idx_companies_active` em `active`

**Propósito:** Base do multi-tenancy. Todas as entidades são vinculadas a uma empresa.

---

### 2. Tabela: `chart_of_accounts` (Plano de Contas)
```sql
CREATE TABLE chart_of_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  code TEXT NOT NULL,              -- Ex: 1.1.01.001
  name TEXT NOT NULL,              -- Ex: Despesas Fixas - Aluguel
  account_type TEXT NOT NULL CHECK(account_type IN ('ASSET', 'LIABILITY', 'EXPENSE', 'REVENUE')),
  parent_id INTEGER,               -- Hierarquia (árvore)
  level INTEGER NOT NULL DEFAULT 1,
  active BOOLEAN DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (company_id) REFERENCES companies(id),
  FOREIGN KEY (parent_id) REFERENCES chart_of_accounts(id),
  UNIQUE(company_id, code)
);
```

**Estrutura Hierárquica:**
```
1.0.0 ATIVO
  1.1.0 Ativo Circulante
    1.1.1 Caixa
2.0.0 PASSIVO
  2.1.0 Passivo Circulante
3.0.0 DESPESAS (← usado em contas a pagar)
  3.1.0 Despesas Fixas
    3.1.1 Aluguel
    3.1.2 Folha
  3.2.0 Despesas Variáveis
    3.2.1 Marketing
    3.2.2 Viagens
```

---

### 3. Tabela: `cost_centers` (Hierarquia de Custos)
```sql
CREATE TABLE cost_centers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  code TEXT NOT NULL,              -- Ex: LOG-001, MKT-002
  name TEXT NOT NULL,
  parent_id INTEGER,               -- Para hierarquia Área → Célula
  level INTEGER NOT NULL DEFAULT 1, -- 1=Área, 2=Célula
  manager_name TEXT,
  manager_email TEXT,
  approval_limit DECIMAL(15, 2) DEFAULT 0, -- Limite de aprovação
  active BOOLEAN DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (company_id) REFERENCES companies(id),
  FOREIGN KEY (parent_id) REFERENCES cost_centers(id),
  UNIQUE(company_id, code)
);
```

**Exemplo de Hierarquia:**
```
Logística (LOG) [level=1, parent_id=NULL]
  ├── Célula Logística A (LOG-A) [level=2, parent_id=1]
  └── Célula Logística B (LOG-B) [level=2, parent_id=1]

Marketing (MKT) [level=1, parent_id=NULL]
  └── Célula Marketing Digital (MKT-DIGITAL) [level=2, parent_id=2]
```

**Propósito do `approval_limit`:**
Se um título for de R$ 25.000 e o gestor da célula tem limite de R$ 10.000, 
o título deve subir para aprovação do gestor da área.

---

### 4. Tabela: `vendors` (Fornecedores)
```sql
CREATE TABLE vendors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  cnpj_cpf TEXT NOT NULL,
  legal_name TEXT NOT NULL,
  trade_name TEXT,
  email TEXT,
  phone TEXT,
  payment_terms TEXT,              -- Ex: "30 dias", "À vista"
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
```

**Dados Bancários:** Necessários para gerar ordem de pagamento (TED/PIX).

---

### 5. Tabela: `invoices` (Títulos a Pagar)
```sql
CREATE TABLE invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  vendor_id INTEGER NOT NULL,
  invoice_number TEXT NOT NULL,
  invoice_date DATE NOT NULL,
  due_date DATE NOT NULL,
  amount DECIMAL(15, 2) NOT NULL,
  description TEXT,
  document_url TEXT,               -- URL do PDF da NF
  
  -- Workflow
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN 
    ('OPEN', 'PENDING_APPROVAL', 'APPROVED', 'SCHEDULED', 'PAID', 'CANCELLED')),
  approval_required BOOLEAN DEFAULT 0,
  approved_by TEXT,
  approved_at DATETIME,
  
  -- Pagamento
  payment_date DATE,
  payment_method TEXT CHECK(payment_method IN 
    ('BANK_TRANSFER', 'BOLETO', 'PIX', 'CHECK', 'DEBIT_CARD', 'CREDIT_CARD')),
  payment_reference TEXT,
  
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  created_by TEXT NOT NULL,
  
  FOREIGN KEY (company_id) REFERENCES companies(id),
  FOREIGN KEY (vendor_id) REFERENCES vendors(id),
  UNIQUE(company_id, invoice_number, vendor_id)
);
```

**Máquina de Estados:**
```
OPEN (Aberto)
  ↓
PENDING_APPROVAL (Em Aprovação) ← Se approval_required = true
  ↓
APPROVED (Aprovado)
  ↓
SCHEDULED (Agendado para Pagamento)
  ↓
PAID (Pago)

CANCELLED (Cancelado) ← Pode acontecer em qualquer estado
```

---

### 6. Tabela: `invoice_splits` (Rateio de Custos)
```sql
CREATE TABLE invoice_splits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL,
  cost_center_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL,
  split_type TEXT NOT NULL DEFAULT 'PERCENTAGE' CHECK(split_type IN ('PERCENTAGE', 'FIXED_AMOUNT')),
  value DECIMAL(15, 2) NOT NULL,   -- Se PERCENTAGE: 0-100, se FIXED_AMOUNT: valor em R$
  amount DECIMAL(15, 2) NOT NULL,  -- Valor calculado final
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  
  FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
  FOREIGN KEY (cost_center_id) REFERENCES cost_centers(id),
  FOREIGN KEY (account_id) REFERENCES chart_of_accounts(id)
);
```

**Exemplo de Rateio:**
Nota Fiscal: R$ 10.000 (Energia Elétrica)

| CC | Conta | Tipo | Valor | Valor Final |
|----|-------|------|-------|-------------|
| TI-DEV | 3.1.3 Energia | PERCENTAGE | 40 | R$ 4.000 |
| LOG-A | 3.1.3 Energia | PERCENTAGE | 30 | R$ 3.000 |
| LOG-B | 3.1.3 Energia | PERCENTAGE | 30 | R$ 3.000 |

**Validação:** Soma de percentuais deve ser 100%.

---

### 7. Tabela: `payments` (Pagamentos - Partida Dobrada)
```sql
CREATE TABLE payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  invoice_id INTEGER NOT NULL,
  payment_date DATE NOT NULL,
  amount_paid DECIMAL(15, 2) NOT NULL,
  payment_method TEXT NOT NULL,
  bank_account TEXT,               -- Conta bancária de saída
  reference_number TEXT,           -- Número do comprovante
  document_url TEXT,               -- URL do comprovante
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  created_by TEXT NOT NULL,
  
  FOREIGN KEY (company_id) REFERENCES companies(id),
  FOREIGN KEY (invoice_id) REFERENCES invoices(id)
);
```

**Princípio da Partida Dobrada:**
```
Lançamento Contábil:
  DÉBITO:  Fornecedores a Pagar (Passivo) - R$ 10.000
  CRÉDITO: Banco Conta Corrente (Ativo)  - R$ 10.000
```

**Quando um pagamento é criado:**
1. Registro é inserido em `payments`
2. `invoices.status` muda para 'PAID'
3. `invoices.payment_date` e `payment_reference` são atualizados
4. Audit log registra a transação

---

### 8. Tabela: `audit_log` (Trilha de Auditoria)
```sql
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,       -- 'INVOICE', 'PAYMENT', 'VENDOR'
  entity_id INTEGER NOT NULL,
  action TEXT NOT NULL CHECK(action IN 
    ('CREATE', 'UPDATE', 'DELETE', 'STATUS_CHANGE', 'APPROVE', 'REJECT')),
  field_name TEXT,
  old_value TEXT,
  new_value TEXT,
  changed_by TEXT NOT NULL,
  changed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  ip_address TEXT,
  user_agent TEXT,
  notes TEXT
);
```

**Exemplo de Registro:**
```json
{
  "entity_type": "INVOICE",
  "entity_id": 123,
  "action": "APPROVE",
  "field_name": "status",
  "old_value": "PENDING_APPROVAL",
  "new_value": "APPROVED",
  "changed_by": "gerente@exemplo.com",
  "changed_at": "2026-02-15 10:30:00"
}
```

**Casos de Uso:**
- Investigar quem aprovou um título de R$ 50.000
- Rastrear alterações de valor (fraude prevention)
- Compliance e auditoria externa

---

### 9. Tabelas de Usuários e Permissões

```sql
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('ADMIN', 'MANAGER', 'ACCOUNTANT', 'VIEWER')),
  active BOOLEAN DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE user_company_permissions (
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
```

**Hierarquia de Permissões:**
- **VIEWER**: can_view = true (só visualizar)
- **ACCOUNTANT**: can_view + can_create + can_edit
- **MANAGER**: can_view + can_create + can_edit + can_approve
- **ADMIN**: todas as permissões

---

## 🔄 Views de Business Intelligence

### View 1: `view_aging_report`
```sql
CREATE VIEW view_aging_report AS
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
```

**Propósito:** Identificar títulos vencidos por faixa de tempo (gestão de liquidez).

---

### View 2: `view_cost_center_expenses`
```sql
CREATE VIEW view_cost_center_expenses AS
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
```

**Propósito:** Análise de gastos por centro de custo ao longo do tempo.

---

### View 3: `view_cash_flow_projection`
```sql
CREATE VIEW view_cash_flow_projection AS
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
```

**Propósito:** Previsão de saída de caixa para os próximos dias/meses.

---

## 🚀 Lógica das Rotas da API

### Grupo 1: Empresas (Companies)

#### `GET /api/companies`
**Descrição:** Lista todas as empresas ativas.
**Query Params:** Nenhum
**Response:**
```json
[
  {
    "id": 1,
    "cnpj": "12.345.678/0001-90",
    "legal_name": "Empresa Exemplo LTDA",
    "trade_name": "Exemplo Corp",
    "active": 1,
    "created_at": "2026-02-15 00:00:00"
  }
]
```

#### `POST /api/companies`
**Descrição:** Cria uma nova empresa.
**Body:**
```json
{
  "cnpj": "98.765.432/0001-10",
  "legal_name": "Nova Empresa SA",
  "trade_name": "Nova Empresa"
}
```
**Validações:**
- CNPJ único
- Campos obrigatórios: cnpj, legal_name, trade_name
**Side Effects:**
- Cria registro em `audit_log` (action='CREATE')

---

### Grupo 2: Títulos (Invoices)

#### `POST /api/invoices`
**Descrição:** Cria um novo título com rateio.
**Body:**
```json
{
  "company_id": 1,
  "vendor_id": 5,
  "invoice_number": "NF-12345",
  "invoice_date": "2026-02-01",
  "due_date": "2026-03-01",
  "amount": 10000.00,
  "description": "Energia Elétrica - Janeiro/2026",
  "approval_required": true,
  "splits": [
    {
      "cost_center_id": 7,
      "account_id": 8,
      "split_type": "PERCENTAGE",
      "value": 40
    },
    {
      "cost_center_id": 4,
      "account_id": 8,
      "split_type": "PERCENTAGE",
      "value": 30
    },
    {
      "cost_center_id": 5,
      "account_id": 8,
      "split_type": "PERCENTAGE",
      "value": 30
    }
  ]
}
```

**Fluxo de Processamento:**
1. **Validar soma de percentuais** (deve ser 100%)
2. **Inserir em `invoices`**
   - Se `approval_required = true`: `status = 'PENDING_APPROVAL'`
   - Caso contrário: `status = 'OPEN'`
3. **Para cada split:**
   - Calcular `amount = (invoice.amount * split.value) / 100`
   - Inserir em `invoice_splits`
4. **Criar audit log** (action='CREATE')

**Validações:**
- Soma de percentuais = 100%
- `vendor_id` existe
- `cost_center_id` e `account_id` existem
- `invoice_number` único para empresa+vendor

---

#### `POST /api/invoices/:id/approve`
**Descrição:** Aprova um título.
**Body:**
```json
{
  "approved_by": "gerente@exemplo.com"
}
```

**Fluxo:**
1. Verificar se `status = 'PENDING_APPROVAL'`
2. Atualizar:
   ```sql
   UPDATE invoices 
   SET status = 'APPROVED', 
       approved_by = ?, 
       approved_at = CURRENT_TIMESTAMP
   WHERE id = ?
   ```
3. Criar audit log (action='APPROVE')

**Regra de Negócio:**
- Apenas gestores com `can_approve = true` podem aprovar
- Se título > `cost_center.approval_limit`, precisa aprovação do nível superior

---

#### `POST /api/invoices/:id/schedule`
**Descrição:** Agenda um título para pagamento.
**Fluxo:**
1. Verificar se `status = 'APPROVED'`
2. Atualizar `status = 'SCHEDULED'`
3. Criar audit log

---

### Grupo 3: Pagamentos (Payments)

#### `POST /api/payments`
**Descrição:** Registra um pagamento (transição para PAID).
**Body:**
```json
{
  "company_id": 1,
  "invoice_id": 123,
  "payment_date": "2026-02-15",
  "amount_paid": 10000.00,
  "payment_method": "PIX",
  "reference_number": "PIX20260215123456",
  "notes": "Pago via banco XYZ"
}
```

**Fluxo (Transação Atômica):**
1. **Inserir em `payments`**
2. **Atualizar `invoices`:**
   ```sql
   UPDATE invoices 
   SET status = 'PAID', 
       payment_date = ?, 
       payment_method = ?,
       payment_reference = ?
   WHERE id = ?
   ```
3. **Criar 2 audit logs:**
   - Um para `PAYMENT` (action='CREATE')
   - Um para `INVOICE` (action='STATUS_CHANGE', old='SCHEDULED', new='PAID')

**Validações:**
- `amount_paid` deve ser igual a `invoices.amount`
- `invoice.status` deve ser 'SCHEDULED'
- `payment_date` não pode ser futuro

---

### Grupo 4: Relatórios de BI

#### `GET /api/reports/dashboard?company_id=1`
**Descrição:** Dashboard principal com 4 KPIs.
**Response:**
```json
{
  "open_invoices": {
    "count": 15,
    "total": 125000.50
  },
  "overdue_invoices": {
    "count": 3,
    "total": 22000.00
  },
  "paid_this_month": {
    "count": 8,
    "total": 85000.00
  },
  "next_30_days": {
    "count": 10,
    "total": 95000.00
  }
}
```

**Queries SQL:**
```sql
-- Títulos em aberto
SELECT COUNT(*), SUM(amount)
FROM invoices
WHERE company_id = ? 
  AND status IN ('OPEN', 'PENDING_APPROVAL', 'APPROVED', 'SCHEDULED')

-- Títulos vencidos
SELECT COUNT(*), SUM(amount)
FROM invoices
WHERE company_id = ?
  AND status NOT IN ('PAID', 'CANCELLED')
  AND due_date < DATE('now')

-- Pagos este mês
SELECT COUNT(*), SUM(amount_paid)
FROM payments
WHERE company_id = ?
  AND strftime('%Y-%m', payment_date) = strftime('%Y-%m', 'now')

-- Próximos 30 dias
SELECT COUNT(*), SUM(amount)
FROM invoices
WHERE company_id = ?
  AND status IN ('APPROVED', 'SCHEDULED')
  AND due_date BETWEEN DATE('now') AND DATE('now', '+30 days')
```

---

#### `GET /api/reports/cash-flow-projection?company_id=1`
**Descrição:** Fluxo de caixa projetado (próximos 60 dias).
**Response:**
```json
[
  {
    "projection_date": "2026-02-20",
    "scheduled_amount": 15000.00,
    "approved_amount": 8000.00,
    "total_projected": 23000.00,
    "invoice_count": 5
  },
  {
    "projection_date": "2026-02-25",
    "scheduled_amount": 30000.00,
    "approved_amount": 12000.00,
    "total_projected": 42000.00,
    "invoice_count": 8
  }
]
```

**Uso:** Gráfico de linha no frontend (Chart.js).

---

#### `GET /api/reports/aging?company_id=1`
**Descrição:** Relatório de títulos vencidos (aging report).
**Response:**
```json
[
  {
    "vendor_name": "Fornecedor XYZ Ltda",
    "invoice_number": "NF-9999",
    "due_date": "2026-01-10",
    "amount": 5000.00,
    "days_overdue": 36,
    "aging_bucket": "31-60_DAYS"
  },
  {
    "vendor_name": "Fornecedor ABC SA",
    "invoice_number": "NF-8888",
    "due_date": "2025-12-01",
    "amount": 12000.00,
    "days_overdue": 76,
    "aging_bucket": "61-90_DAYS"
  }
]
```

**Uso:** Tabela de priorização de pagamentos (títulos mais antigos primeiro).

---

## 🔐 Segurança e Compliance

### Princípios Implementados

1. **Audit Trail Imutável**
   - Toda alteração em títulos é registrada
   - Campos rastreados: usuário, timestamp, IP, valores old/new
   - Não há função de DELETE no audit_log

2. **Princípio da Partida Dobrada**
   - Pagamento sempre afeta duas contas:
     - Débito: Passivo (Fornecedores a Pagar)
     - Crédito: Ativo (Banco)
   - Garante balanço contábil

3. **Workflow de Aprovação**
   - Limites por gestor (approval_limit)
   - Títulos acima do limite sobem hierarquia
   - Histórico de quem aprovou

4. **Isolamento Multi-tenant**
   - Todas as queries têm `WHERE company_id = ?`
   - Usuários só veem dados das empresas permitidas

---

## 📈 Casos de Uso Práticos

### Caso 1: Lançamento de Nota Fiscal com Rateio

**Cenário:**
Uma conta de energia de R$ 10.000 precisa ser rateada entre 3 células.

**Passos:**
1. Usuário acessa "Novo Título"
2. Preenche:
   - Fornecedor: Light SA
   - NF: 123456
   - Vencimento: 20/03/2026
   - Valor: R$ 10.000
3. Adiciona 3 rateios:
   - TI-DEV: 40% (R$ 4.000) → Conta 3.1.3 (Energia)
   - LOG-A: 30% (R$ 3.000) → Conta 3.1.3
   - LOG-B: 30% (R$ 3.000) → Conta 3.1.3
4. Sistema valida: 40 + 30 + 30 = 100% ✅
5. Salva:
   - 1 registro em `invoices` (status='OPEN')
   - 3 registros em `invoice_splits`
   - 1 registro em `audit_log`

---

### Caso 2: Fluxo de Aprovação

**Cenário:**
Título de R$ 25.000 excede limite do gestor de célula (R$ 10.000).

**Passos:**
1. Sistema detecta: `amount > cost_center.approval_limit`
2. Define `approval_required = true`
3. Status inicial: `PENDING_APPROVAL`
4. Notificação para gestor da área (parent_id)
5. Gestor acessa sistema e aprova
6. Status muda para `APPROVED`
7. Audit log registra: quem aprovou + timestamp

---

### Caso 3: Pagamento e Baixa

**Cenário:**
Pagamento via PIX de R$ 10.000 para fornecedor.

**Passos:**
1. Usuário seleciona título em status `SCHEDULED`
2. Clica em "Pagar"
3. Informa:
   - Data: 15/02/2026
   - Método: PIX
   - Comprovante: PIX20260215123456
4. Sistema executa:
   ```sql
   BEGIN TRANSACTION;
   
   INSERT INTO payments (...) VALUES (...);
   
   UPDATE invoices 
   SET status = 'PAID', payment_date = ?, payment_reference = ?
   WHERE id = ?;
   
   INSERT INTO audit_log (entity_type, entity_id, action, ...) 
   VALUES ('PAYMENT', ?, 'CREATE', ...);
   
   INSERT INTO audit_log (entity_type, entity_id, action, old_value, new_value, ...)
   VALUES ('INVOICE', ?, 'STATUS_CHANGE', 'SCHEDULED', 'PAID', ...);
   
   COMMIT;
   ```

---

## 🎨 Interface do Usuário - Esboço

### Tela: Lançamento de Nota

```
┌─────────────────────────────────────────────────────────┐
│  Novo Lançamento de Título                              │
├─────────────────────────────────────────────────────────┤
│                                                         │
│  Fornecedor: [▼ Selecionar fornecedor]                 │
│  Número NF:  [____________]                             │
│  Data NF:    [__/__/____]                               │
│  Vencimento: [__/__/____]                               │
│  Valor:      R$ [____________]                          │
│                                                         │
│  □ Requer Aprovação                                     │
│                                                         │
│  ───────────────────────────────────────────────────    │
│  Rateio de Custos                  [+ Adicionar Rateio] │
│  ───────────────────────────────────────────────────    │
│                                                         │
│  Rateio #1                                      [🗑️]    │
│  Centro de Custo: [▼ TI-DEV]                            │
│  Conta Contábil:  [▼ 3.1.3 - Energia]                  │
│  Tipo:            [▼ Percentual]                        │
│  Valor:           [40] %                                │
│                                                         │
│  Rateio #2                                      [🗑️]    │
│  Centro de Custo: [▼ LOG-A]                             │
│  Conta Contábil:  [▼ 3.1.3 - Energia]                  │
│  Tipo:            [▼ Percentual]                        │
│  Valor:           [30] %                                │
│                                                         │
│  Total Rateado: 70% ⚠️ (faltam 30%)                     │
│                                                         │
│  [Salvar Título]  [Cancelar]                            │
└─────────────────────────────────────────────────────────┘
```

---

### Tela: Lista de Títulos

```
┌────────────────────────────────────────────────────────────────────────┐
│  Títulos a Pagar                                                       │
├────────────────────────────────────────────────────────────────────────┤
│  Filtros: [Status: Todos ▼]  [Fornecedor: ___]  [Período: ___]       │
├──────────┬────────────────┬────────────┬────────────┬────────┬────────┤
│  NF      │  Fornecedor    │  Venc.     │  Valor     │ Status │ Ações  │
├──────────┼────────────────┼────────────┼────────────┼────────┼────────┤
│ 123456   │ Light SA       │ 20/03/2026 │ 10.000,00  │ 🟡 Em  │ 👁 ✓ ✗ │
│          │                │            │            │Aprovação│        │
├──────────┼────────────────┼────────────┼────────────┼────────┼────────┤
│ 789012   │ Telecom XYZ    │ 25/02/2026 │ 5.000,00   │ 🟢 Agd │ 👁 💵  │
│          │                │            │            │        │        │
├──────────┼────────────────┼────────────┼────────────┼────────┼────────┤
│ 456789   │ Fornecedor ABC │ 10/02/2026 │ 8.000,00   │ 🔵 Pago│ 👁 📄  │
└──────────┴────────────────┴────────────┴────────────┴────────┴────────┘

Legenda:
👁 = Visualizar  ✓ = Aprovar  ✗ = Rejeitar  💵 = Pagar  📄 = Comprovante
```

---

### Dashboard BI

```
┌────────────────────────────────────────────────────────────┐
│  Dashboard - Contas a Pagar                                │
├─────────────┬─────────────┬─────────────┬─────────────────┤
│ 📋 Abertos  │ ⚠️ Vencidos │ ✅ Pagos    │ 📅 Próx. 30d    │
│             │             │             │                 │
│     15      │      3      │      8      │      10         │
│ R$ 125.000  │ R$ 22.000   │ R$ 85.000   │ R$ 95.000       │
└─────────────┴─────────────┴─────────────┴─────────────────┘

┌────────────────────────────┬──────────────────────────────┐
│  Fluxo de Caixa Projetado  │  Gastos por Centro de Custo  │
│                            │                              │
│  📊 [Gráfico de Linha]     │  📊 [Gráfico de Barras]      │
│                            │                              │
│  Eixo X: Datas             │  TI-DEV:    █████ 40k        │
│  Eixo Y: Valores R$        │  LOG-A:     ████  35k        │
│                            │  MKT:       ███   28k        │
└────────────────────────────┴──────────────────────────────┘

┌──────────────────────────────────────────────────────────┐
│  Aging Report - Títulos Vencidos                         │
├────────────┬───────┬──────────┬────────────┬─────────────┤
│ Fornecedor │  NF   │  Valor   │  Venc.     │  Dias Atraso│
├────────────┼───────┼──────────┼────────────┼─────────────┤
│ ABC SA     │ 9999  │ 12.000   │ 01/12/2025 │     76      │
│            │       │          │            │  🔴 61-90d  │
└────────────┴───────┴──────────┴────────────┴─────────────┘
```

---

## 🚀 Deploy e Produção

### Pré-requisitos
1. Conta Cloudflare (free tier OK)
2. Wrangler CLI instalado
3. D1 Database criado

### Passos para Deploy

```bash
# 1. Criar D1 Database
npx wrangler d1 create webapp-production
# Copiar database_id para wrangler.jsonc

# 2. Aplicar migrations na produção
npx wrangler d1 migrations apply webapp-production

# 3. Build do projeto
npm run build

# 4. Deploy para Cloudflare Pages
npx wrangler pages deploy dist --project-name webapp

# URLs geradas:
# Production: https://webapp.pages.dev
# Branch: https://main.webapp.pages.dev
```

---

## 🎓 Conclusão

Este sistema implementa **práticas de engenharia de nível corporativo**:

✅ **Arquitetura Multi-tenant** escalável  
✅ **Audit Trail** completo para compliance  
✅ **Workflow de Aprovação** configurável  
✅ **Rateio de Custos** flexível  
✅ **Business Intelligence** integrado  
✅ **Princípios Contábeis** (Partida Dobrada)  
✅ **Schema Relacional** normalizado  
✅ **API RESTful** bem documentada  

**Stack Moderna:**
- Backend: Hono (edge-first)
- Database: Cloudflare D1 (SQLite global)
- Frontend: TailwindCSS + Chart.js
- Deploy: Cloudflare Pages (CDN global)

**Pronto para Produção** com recursos de nível empresarial! 🎯
