import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { testSeedSql } from './testSeedSql'

// `npm run seed:sql`: rewrites backend/db/seed/test_data.sql.
const out = fileURLToPath(new URL('../../backend/db/seed/test_data.sql', import.meta.url))
writeFileSync(out, testSeedSql())
console.log(`wrote ${out}`)
