import fs from 'node:fs';
import path from 'node:path';

const BATCHES_DIR = path.resolve(__dirname, '../../responses/batches');

/**
 * Read-only loader for pre-existing batch JSON fixtures under src/tests/responses/batches/.
 * Never modifies, creates, or deletes pre-existing test data.
 */
export function loadExistingBatchFixture(fileName) {
  const fullPath = path.join(BATCHES_DIR, fileName);
  return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
}

export const SERVICE_ROOT = 'https://sap.example.test/sap/opu/odata/sap/ZCHR_MYTIMESHEET_V2_SRV';
export const DECLARATIONS_SERVICE_ROOT = 'https://sap.example.test/sap/opu/odata/sap/ZCHR_DECLARATIONS_V2_SRV';
export const V4_SERVICE_ROOT = 'https://sap.example.test/sap/opu/odata4/sap/zsd_sales_v4/srvd/sap/zsd_sales/0001';

export const COMPLEX_ODATA_URL =
  `${SERVICE_ROOT}/TimeEventSet` +
  `?$filter=(Pernr%20eq%20'00012345'%20and%20(Status%20eq%20'APPROVED'%20or%20Status%20eq%20'POSTED'))` +
  `&$select=Pernr,WorkDate,Status,Hours` +
  `&$expand=ToEmployee` +
  `&$orderby=WorkDate%20desc` +
  `&$top=20&$skip=0&$inlinecount=allpages`;

export const QUOTED_LOGIC_FILTER_URL =
  `${DECLARATIONS_SERVICE_ROOT}/DeclarationsSet` +
  `?$filter=DeclarationName%20eq%20'Work%20and%20Home%20or%20Office'%20and%20Active%20eq%20true`;

export const MALFORMED_PERCENT_URL =
  `${SERVICE_ROOT}/EmployeeSet?$filter=Name%20eq%20'%E0%A4%A'`;

export const VALUE_MEDIA_URL =
  `${DECLARATIONS_SERVICE_ROOT}/DeclarationFileSet('DOC001')/$value`;

export const BATCH_BOUNDARY = 'batch_e2e_001';
export const CHANGESET_BOUNDARY = 'changeset_e2e_001';

export const BATCH_REQUEST_V2 = [
  `--${BATCH_BOUNDARY}`,
  'Content-Type: application/http',
  'Content-Transfer-Encoding: binary',
  '',
  'GET EmployeeSet?$top=5&$format=json HTTP/1.1',
  'Accept: application/json',
  '',
  '',
  `--${BATCH_BOUNDARY}`,
  `Content-Type: multipart/mixed; boundary=${CHANGESET_BOUNDARY}`,
  '',
  `--${CHANGESET_BOUNDARY}`,
  'Content-Type: application/http',
  'Content-Transfer-Encoding: binary',
  'Content-ID: 1',
  '',
  'POST TimeEventSet HTTP/1.1',
  'Content-Type: application/json',
  'Accept: application/json',
  '',
  JSON.stringify({ Pernr: '00012345', WorkDate: '/Date(1754006400000)/', Hours: '8.00' }),
  `--${CHANGESET_BOUNDARY}`,
  'Content-Type: application/http',
  'Content-Transfer-Encoding: binary',
  'Content-ID: 2',
  '',
  "MERGE TimeEventSet(Pernr='00012345',SeqNo='001') HTTP/1.1",
  'Content-Type: application/json',
  '',
  JSON.stringify({ Hours: '7.50', Note: 'Adjusted' }),
  `--${CHANGESET_BOUNDARY}`,
  'Content-Type: application/http',
  'Content-Transfer-Encoding: binary',
  'Content-ID: 3',
  '',
  "PATCH TimeEventSet(Pernr='00012345',SeqNo='002') HTTP/1.1",
  'Content-Type: application/json',
  '',
  JSON.stringify({ Status: 'SUBMITTED' }),
  `--${CHANGESET_BOUNDARY}`,
  'Content-Type: application/http',
  'Content-Transfer-Encoding: binary',
  'Content-ID: 4',
  '',
  "PUT EmployeeSet('00012345') HTTP/1.1",
  'Content-Type: application/json',
  '',
  JSON.stringify({ Pernr: '00012345', Email: 'renato@example.test' }),
  `--${CHANGESET_BOUNDARY}`,
  'Content-Type: application/http',
  'Content-Transfer-Encoding: binary',
  'Content-ID: 5',
  '',
  "DELETE TimeEventSet(Pernr='00012345',SeqNo='999') HTTP/1.1",
  '',
  '',
  `--${CHANGESET_BOUNDARY}--`,
  `--${BATCH_BOUNDARY}--`,
].join('\r\n');

export const BATCH_RESPONSE_V2 = [
  `--${BATCH_BOUNDARY}`,
  'Content-Type: application/http',
  'Content-Transfer-Encoding: binary',
  '',
  'HTTP/1.1 200 OK',
  'Content-Type: application/json; charset=utf-8',
  '',
  JSON.stringify({ d: { results: [{ Pernr: '00012345', Ename: 'Renato Ordonho' }] } }),
  `--${BATCH_BOUNDARY}`,
  `Content-Type: multipart/mixed; boundary=${CHANGESET_BOUNDARY}_res`,
  '',
  `--${CHANGESET_BOUNDARY}_res`,
  'Content-Type: application/http',
  'Content-Transfer-Encoding: binary',
  'Content-ID: 1',
  '',
  'HTTP/1.1 201 Created',
  'Content-Type: application/json',
  '',
  JSON.stringify({ d: { Pernr: '00012345', SeqNo: '001', Hours: '8.00' } }),
  `--${CHANGESET_BOUNDARY}_res`,
  'Content-Type: application/http',
  'Content-Transfer-Encoding: binary',
  'Content-ID: 2',
  '',
  'HTTP/1.1 204 No Content',
  '',
  '',
  `--${CHANGESET_BOUNDARY}_res`,
  'Content-Type: application/http',
  'Content-Transfer-Encoding: binary',
  'Content-ID: 3',
  '',
  'HTTP/1.1 204 No Content',
  '',
  '',
  `--${CHANGESET_BOUNDARY}_res`,
  'Content-Type: application/http',
  'Content-Transfer-Encoding: binary',
  'Content-ID: 4',
  '',
  'HTTP/1.1 200 OK',
  'Content-Type: application/json',
  '',
  JSON.stringify({ d: { Pernr: '00012345', Email: 'renato@example.test' } }),
  `--${CHANGESET_BOUNDARY}_res`,
  'Content-Type: application/http',
  'Content-Transfer-Encoding: binary',
  'Content-ID: 5',
  '',
  'HTTP/1.1 204 No Content',
  '',
  '',
  `--${CHANGESET_BOUNDARY}_res--`,
  `--${BATCH_BOUNDARY}--`,
].join('\r\n');

export const BATCH_QUOTED_BOUNDARY = 'batch_quoted_789';
export const BATCH_QUOTED_REQUEST = [
  `--${BATCH_QUOTED_BOUNDARY}`,
  'Content-Type: application/http',
  'Content-Transfer-Encoding: binary',
  '',
  'GET UserLoggedSet HTTP/1.1',
  'Accept: application/json',
  '',
  '',
  `--${BATCH_QUOTED_BOUNDARY}--`,
].join('\r\n');

export const BATCH_QUOTED_RESPONSE = [
  `--${BATCH_QUOTED_BOUNDARY}`,
  'Content-Type: application/http',
  'Content-Transfer-Encoding: binary',
  '',
  'HTTP/1.1 200 OK',
  'Content-Type: application/json',
  '',
  JSON.stringify({ d: { results: [{ Pernr: '00012345', Ename: 'RENATO ORDONHO' }] } }),
  `--${BATCH_QUOTED_BOUNDARY}--`,
].join('\r\n');

export const BATCH_MISMATCHED_REQUEST = [
  `--${BATCH_BOUNDARY}`,
  'Content-Type: application/http',
  '',
  'GET EmployeeSet HTTP/1.1',
  '',
  '',
  `--${BATCH_BOUNDARY}`,
  'Content-Type: application/http',
  '',
  'GET PeriodFilter HTTP/1.1',
  '',
  '',
  `--${BATCH_BOUNDARY}--`,
].join('\r\n');

export const BATCH_MISMATCHED_RESPONSE = [
  `--${BATCH_BOUNDARY}`,
  'Content-Type: application/http',
  '',
  'HTTP/1.1 200 OK',
  'Content-Type: application/json',
  '',
  JSON.stringify({ d: { results: [{ Pernr: '00012345' }] } }),
  `--${BATCH_BOUNDARY}--`,
].join('\r\n');

export const EDMX_V2_XML = `<?xml version="1.0" encoding="utf-8"?>
<edmx:Edmx Version="1.0" xmlns:edmx="http://schemas.microsoft.com/ado/2007/06/edmx" xmlns:sap="http://www.sap.com/Protocols/SAPData">
  <edmx:DataServices m:DataServiceVersion="2.0" xmlns:m="http://schemas.microsoft.com/ado/2007/08/dataservices/metadata">
    <Schema Namespace="ZCHR_MYTIMESHEET_V2_SRV" xmlns="http://schemas.microsoft.com/ado/2008/09/edm">
      <ComplexType Name="AuditInfo">
        <Property Name="ChangedBy" Type="Edm.String" MaxLength="12" />
        <Property Name="ChangedAt" Type="Edm.DateTime" />
      </ComplexType>
      <EntityType Name="Employee">
        <Key>
          <PropertyRef Name="Pernr" />
        </Key>
        <Property Name="Pernr" Type="Edm.String" Nullable="false" MaxLength="8" sap:label="Employee ID" />
        <Property Name="Ename" Type="Edm.String" MaxLength="40" sap:label="Full Name" />
        <Property Name="Department" Type="Edm.String" MaxLength="30" />
        <Property Name="Audit" Type="ZCHR_MYTIMESHEET_V2_SRV.AuditInfo" Nullable="false" />
        <NavigationProperty Name="ToTimeEvents" Relationship="ZCHR_MYTIMESHEET_V2_SRV.EmpToTimeEvents" FromRole="FromEmp" ToRole="ToTime" />
      </EntityType>
      <EntityType Name="TimeEvent">
        <Key>
          <PropertyRef Name="Pernr" />
          <PropertyRef Name="SeqNo" />
        </Key>
        <Property Name="Pernr" Type="Edm.String" Nullable="false" MaxLength="8" />
        <Property Name="SeqNo" Type="Edm.String" Nullable="false" MaxLength="4" />
        <Property Name="WorkDate" Type="Edm.DateTime" />
        <Property Name="Hours" Type="Edm.Decimal" Precision="5" Scale="2" />
        <Property Name="Status" Type="Edm.String" MaxLength="20" />
        <NavigationProperty Name="ToEmployee" Relationship="ZCHR_MYTIMESHEET_V2_SRV.EmpToTimeEvents" FromRole="ToTime" ToRole="FromEmp" />
      </EntityType>
      <Association Name="EmpToTimeEvents">
        <End Type="ZCHR_MYTIMESHEET_V2_SRV.Employee" Multiplicity="1" Role="FromEmp" />
        <End Type="ZCHR_MYTIMESHEET_V2_SRV.TimeEvent" Multiplicity="*" Role="ToTime" />
      </Association>
      <EntityContainer Name="ZCHR_MYTIMESHEET_V2_SRV_Entities" m:IsDefaultEntityContainer="true">
        <EntitySet Name="EmployeeSet" EntityType="ZCHR_MYTIMESHEET_V2_SRV.Employee" />
        <EntitySet Name="TimeEventSet" EntityType="ZCHR_MYTIMESHEET_V2_SRV.TimeEvent" />
        <FunctionImport Name="ApproveTimesheet" ReturnType="ZCHR_MYTIMESHEET_V2_SRV.TimeEvent" EntitySet="TimeEventSet" m:HttpMethod="POST">
          <Parameter Name="Pernr" Type="Edm.String" Mode="In" />
        </FunctionImport>
      </EntityContainer>
    </Schema>
  </edmx:DataServices>
</edmx:Edmx>`;

export const EDMX_V4_XML = `<?xml version="1.0" encoding="utf-8"?>
<edmx:Edmx Version="4.0" xmlns:edmx="http://docs.oasis-open.org/odata/ns/edmx">
  <edmx:DataServices>
    <Schema Namespace="com.sap.gateway.srvd.zsd_sales.v0001" xmlns="http://docs.oasis-open.org/odata/ns/edm">
      <ComplexType Name="MoneyAmount">
        <Property Name="Amount" Type="Edm.Decimal" />
        <Property Name="Currency" Type="Edm.String" MaxLength="5" />
      </ComplexType>
      <EntityType Name="SalesOrderType">
        <Key>
          <PropertyRef Name="SalesOrder" />
        </Key>
        <Property Name="SalesOrder" Type="Edm.String" Nullable="false" MaxLength="10" />
        <Property Name="SoldToParty" Type="Edm.String" MaxLength="10" />
        <Property Name="NetTotal" Type="com.sap.gateway.srvd.zsd_sales.v0001.MoneyAmount" />
        <NavigationProperty Name="_Items" Type="Collection(com.sap.gateway.srvd.zsd_sales.v0001.SalesOrderItemType)" />
      </EntityType>
      <EntityType Name="SalesOrderItemType">
        <Key>
          <PropertyRef Name="SalesOrder" />
          <PropertyRef Name="SalesOrderItem" />
        </Key>
        <Property Name="SalesOrder" Type="Edm.String" Nullable="false" />
        <Property Name="SalesOrderItem" Type="Edm.String" Nullable="false" />
        <Property Name="Material" Type="Edm.String" />
      </EntityType>
      <Action Name="ReleaseOrder" IsBound="true">
        <Parameter Name="in" Type="com.sap.gateway.srvd.zsd_sales.v0001.SalesOrderType" />
      </Action>
      <EntityContainer Name="Container">
        <EntitySet Name="SalesOrder" EntityType="com.sap.gateway.srvd.zsd_sales.v0001.SalesOrderType">
          <NavigationPropertyBinding Path="_Items" Target="SalesOrderItem" />
        </EntitySet>
        <EntitySet Name="SalesOrderItem" EntityType="com.sap.gateway.srvd.zsd_sales.v0001.SalesOrderItemType" />
      </EntityContainer>
    </Schema>
  </edmx:DataServices>
</edmx:Edmx>`;

export const MALFORMED_EDMX_XML = '<?xml version="1.0"?><edmx:Edmx><Schema><EntityType Name="Broken"';

export const ODATA_DATE_PAYLOAD = {
  d: {
    WorkDateUtc: '/Date(1754006400000)/',
    WorkDateOffset: '/Date(1754006400000-0300)/',
    NegativeDate: '/Date(-86400000)/',
  },
};

export const XML_ERROR_RESPONSE = `<?xml version="1.0" encoding="utf-8"?>
<error xmlns="http://schemas.microsoft.com/ado/2007/08/dataservices/metadata">
  <code>SY/530</code>
  <message xml:lang="en">Resource not found for segment 'InvalidSet'.</message>
</error>`;

export const HTML_500_RESPONSE = `<!DOCTYPE html><html><head><title>500 SAP Internal Server Error</title></head><body><h1>500 Internal Server Error</h1><p>ABAP runtime dump</p></body></html>`;

export function createLargePayload(targetBytes = 1100000) {
  const chunk = 'A'.repeat(1000);
  const items = [];
  const count = Math.ceil(targetBytes / 1040);
  for (let i = 0; i < count; i++) {
    items.push({ id: i, text: chunk });
  }
  return JSON.stringify({ d: { results: items } });
}

export function createMockRules() {
  return {
    substringEmployee: {
      id: 'rule-emp-sub',
      name: 'Mock EmployeeSet (Substring)',
      enabled: true,
      matchType: 'substring',
      urlPattern: 'EmployeeSet',
      method: 'GET',
      status: 200,
      statusText: 'OK',
      headers: [{ name: 'content-type', value: 'application/json' }],
      body: JSON.stringify({ d: { results: [{ Pernr: '99999999', Ename: 'Mocked Employee' }] } }),
      delayMs: 0,
      matchBatchSubRequests: true,
    },
    exactPeriod: {
      id: 'rule-period-exact',
      name: 'Mock PeriodFilter (Exact)',
      enabled: true,
      matchType: 'exact',
      urlPattern: `${SERVICE_ROOT}/PeriodFilter`,
      method: 'GET',
      status: 200,
      statusText: 'OK',
      headers: [{ name: 'content-type', value: 'application/json' }],
      body: JSON.stringify({ d: { results: [{ PeriodId: '2026-11', Mocked: true }] } }),
      delayMs: 0,
      matchBatchSubRequests: false,
    },
    regexTimeEvent: {
      id: 'rule-time-regex',
      name: 'Mock TimeEventSet (Regex)',
      enabled: true,
      matchType: 'regex',
      urlPattern: 'TimeEventSet(\\?.*)?$',
      method: 'ALL',
      status: 200,
      statusText: 'OK',
      headers: [{ name: 'content-type', value: 'application/json' }],
      body: JSON.stringify({ d: { results: [{ SeqNo: 'M01', Hours: '12.00' }] } }),
      delayMs: 0,
      matchBatchSubRequests: true,
    },
    status204Delete: {
      id: 'rule-del-204',
      name: 'Mock DELETE 204',
      enabled: true,
      matchType: 'substring',
      urlPattern: 'TimeEventSet',
      method: 'DELETE',
      status: 204,
      statusText: 'No Content',
      headers: [],
      body: '',
      delayMs: 0,
      matchBatchSubRequests: true,
    },
    status500Error: {
      id: 'rule-500-err',
      name: 'Mock Backend 500',
      enabled: true,
      matchType: 'substring',
      urlPattern: 'DeclarationsSet',
      method: 'GET',
      status: 500,
      statusText: 'Internal Server Error',
      headers: [{ name: 'content-type', value: 'application/json' }],
      body: JSON.stringify({ error: { code: 'MOCK/500', message: { value: 'Simulated failure' } } }),
      delayMs: 0,
      matchBatchSubRequests: true,
    },
    delayedRule: {
      id: 'rule-delay',
      name: 'Mock Delayed Response',
      enabled: true,
      matchType: 'substring',
      urlPattern: 'UserLoggedSet',
      method: 'GET',
      status: 200,
      statusText: 'OK',
      headers: [{ name: 'content-type', value: 'application/json' }],
      body: JSON.stringify({ d: { results: [{ User: 'DELAYED_MOCK' }] } }),
      delayMs: 25,
      matchBatchSubRequests: false,
    },
    disabledRule: {
      id: 'rule-disabled',
      name: 'Disabled Rule',
      enabled: false,
      matchType: 'substring',
      urlPattern: 'EmployeeSet',
      method: 'GET',
      status: 503,
      statusText: 'Service Unavailable',
      headers: [],
      body: 'Should not intercept',
      delayMs: 0,
      matchBatchSubRequests: true,
    },
    invalidRegexRule: {
      id: 'rule-bad-regex',
      name: 'Invalid Regex Rule',
      enabled: true,
      matchType: 'regex',
      urlPattern: '([unclosed',
      method: 'GET',
      status: 200,
      statusText: 'OK',
      headers: [],
      body: '{}',
      delayMs: 0,
      matchBatchSubRequests: false,
    },
  };
}

export function createHarEntry(overrides = {}) {
  return {
    url: `${SERVICE_ROOT}/EmployeeSet?$top=10`,
    method: 'GET',
    status: 200,
    statusText: 'OK',
    mimeType: 'application/json',
    time: 37,
    requestHeaders: [
      { name: 'Accept', value: 'application/json' },
      { name: 'Authorization', value: 'Bearer secret-token-abc' },
    ],
    responseHeaders: [
      { name: 'content-type', value: 'application/json; charset=utf-8' },
      { name: 'sap-server', value: 'true' },
    ],
    postData: undefined,
    ...overrides,
  };
}
