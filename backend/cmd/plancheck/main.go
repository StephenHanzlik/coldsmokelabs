// Command plancheck runs Plan forms through the Plan check's text questions
// and prints each question's probability of yes, to set
// plancheck.Thresholds from real answers (docs/plan-check.md, Validation).
//
//	CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_AI_TOKEN=... go run ./cmd/plancheck plan.json [more.json ...]
//
// Each file is one Plan form (the "form" object of a plans.draft), as JSON.
// Nothing about the trip is sent, so the danger rule is skipped.
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"time"

	"coldsmokelabs/internal/plancheck"
	"coldsmokelabs/internal/workersai"
)

func main() {
	model := flag.String("model", workersai.ClefFlash, "the Clef model")
	flag.Parse()
	account, token := os.Getenv("CLOUDFLARE_ACCOUNT_ID"), os.Getenv("CLOUDFLARE_AI_TOKEN")
	if account == "" || token == "" || flag.NArg() == 0 {
		fmt.Fprintln(os.Stderr, "usage: CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_AI_TOKEN=... plancheck [-model id] plan.json ...")
		os.Exit(2)
	}
	clef := workersai.NewClient(account, token, *model)
	for _, path := range flag.Args() {
		raw, err := os.ReadFile(path)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		in := plancheck.Input{Form: plancheck.ParseForm(json.RawMessage(raw)), RatingSkipped: "no trip"}
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		dec, err := plancheck.Ask(ctx, in, clef)
		res := plancheck.Check(ctx, in, nil, time.Now())
		cancel()
		fmt.Printf("== %s\n", path)
		if err != nil {
			fmt.Printf("   text check failed: %v\n", err)
		}
		for _, line := range plancheck.Probabilities(dec) {
			fmt.Println("  ", line)
		}
		fmt.Printf("   input tokens: %d\n", dec.Usage.InputTokens)
		for _, f := range res.Findings {
			fmt.Printf("   rule %-10s %s\n", f.Level, f.Message)
		}
	}
}
