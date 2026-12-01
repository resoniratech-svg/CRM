const fs = require('fs');

const path = 'supabase/migrations/20261121000002_rls_policies.sql';
let sql = fs.readFileSync(path, 'utf8');

sql = sql.replace(/CREATE POLICY\s+"([^"]+)"\s+ON\s+([^\s\n]+)/g, (match, name, table) => {
  return `DROP POLICY IF EXISTS "${name}" ON ${table};\n${match}`;
});

fs.writeFileSync(path, sql);
console.log('Successfully made RLS policies idempotent');
