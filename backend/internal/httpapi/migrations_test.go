package httpapi

import (
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
)

// SchemaSQL (exported for the httpapi_test package) is every up migration in db/migrate, in order: the schema a real
// database has once `migrate up` has run.
func SchemaSQL(t *testing.T) string {
	t.Helper()
	files, err := filepath.Glob("../../db/migrate/*.up.sql")
	if err != nil || len(files) == 0 {
		t.Fatalf("find migrations: %v (%d files)", err, len(files))
	}
	sort.Strings(files)
	var b strings.Builder
	for _, f := range files {
		sql, err := os.ReadFile(f)
		if err != nil {
			t.Fatalf("read %s: %v", f, err)
		}
		b.Write(sql)
		b.WriteString("\n")
	}
	return b.String()
}
