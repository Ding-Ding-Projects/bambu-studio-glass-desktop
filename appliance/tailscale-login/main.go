// Command tailscale-login serves the private network sign-in page that runs beside an appliance image's app.
//
// It drives Tailscale's normal browser sign-in through the tailscale command line, talking to tailscaled over its
// socket: Start runs `tailscale up`, the page shows the sign-in link Tailscale gives, the person signs in on
// Tailscale's own page, and once the device has joined the page shows the network name, the device's address and
// the app's links, each listed only after a real request to it answered. No key or token is accepted, stored or
// logged here, Tailscale's public sharing (Funnel and Serve) is never used, and the page answers only requests from
// loopback, private, link-local and Tailscale addresses.
//
// Per instance only the app's name and the two ports change: APP_NAME, APP_PORT and LOGIN_PORT.
package main

import (
	"bufio"
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed page.html
var pageHTML string

//go:embed app.js
var appJS string

// Config is what changes per instance, read from the environment.
type Config struct {
	AppName   string // shown on the page
	AppPort   int    // the app's own port, checked once joined
	LoginPort int    // this page's port; never the app's
	Socket    string // tailscaled's socket, shared with the tailscale container
	Hostname  string // the device name in the tailnet; empty keeps Tailscale's default
	Tailscale string // the tailscale command line
}

func configFromEnv() (Config, error) {
	c := Config{
		AppName:   strings.TrimSpace(os.Getenv("APP_NAME")),
		Socket:    envOr("TS_SOCKET", "/var/run/tailscale/tailscaled.sock"),
		Hostname:  strings.TrimSpace(os.Getenv("TS_HOSTNAME")),
		Tailscale: envOr("TAILSCALE_BIN", "tailscale"),
	}
	var err error
	if c.AppName == "" {
		return c, errors.New("APP_NAME is not set")
	}
	if c.AppPort, err = port(os.Getenv("APP_PORT")); err != nil {
		return c, fmt.Errorf("APP_PORT: %w", err)
	}
	if c.LoginPort, err = port(envOr("LOGIN_PORT", "8099")); err != nil {
		return c, fmt.Errorf("LOGIN_PORT: %w", err)
	}
	if c.LoginPort == c.AppPort {
		return c, errors.New("LOGIN_PORT must differ from APP_PORT")
	}
	return c, nil
}

func envOr(k, def string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return def
}

func port(s string) (int, error) {
	n, err := strconv.Atoi(strings.TrimSpace(s))
	if err != nil || n < 1 || n > 65535 {
		return 0, fmt.Errorf("%q is not a port from 1 to 65535", s)
	}
	return n, nil
}

// ---------------------------------------------------------------- the state the page shows

// Link is one place the app can be opened, listed only after a request to it answered.
type Link struct {
	Label string `json:"label"`
	URL   string `json:"url"`
}

// State is what /api/state returns. Stage is ready, waiting, joined or failed.
type State struct {
	Stage     string `json:"stage"`
	AppName   string `json:"appName"`
	AppPort   int    `json:"appPort"`
	LoginPort int    `json:"loginPort"`
	AuthURL   string `json:"authUrl,omitempty"`
	Tailnet   string `json:"tailnet,omitempty"`
	Address   string `json:"address,omitempty"`
	Links     []Link `json:"links,omitempty"`
	Reason    string `json:"reason,omitempty"`
}

// status is the part of `tailscale status --json` this page reads.
type status struct {
	BackendState   string
	AuthURL        string
	CurrentTailnet *struct{ Name string }
	Self           *struct {
		TailscaleIPs []string
		DNSName      string
	}
}

type checkedLink struct {
	ok bool
	at time.Time
}

// Server keeps the one sign-in in progress.
type Server struct {
	cfg  Config
	run  func(ctx context.Context, args ...string) ([]byte, error)
	http *http.Client

	mu      sync.Mutex
	checked map[string]checkedLink
	up      *exec.Cmd
	upURL   string
	failed  string
	started time.Time
}

func NewServer(cfg Config) *Server {
	s := &Server{cfg: cfg, http: &http.Client{Timeout: 4 * time.Second}}
	s.run = func(ctx context.Context, args ...string) ([]byte, error) {
		cmd := exec.CommandContext(ctx, cfg.Tailscale, append([]string{"--socket=" + cfg.Socket}, args...)...)
		var out, errb bytes.Buffer
		cmd.Stdout, cmd.Stderr = &out, &errb
		err := cmd.Run()
		if err != nil {
			return out.Bytes(), fmt.Errorf("%v: %s", err, lastLine(errb.String()))
		}
		return out.Bytes(), nil
	}
	return s
}

func lastLine(s string) string {
	lines := strings.Split(strings.TrimSpace(s), "\n")
	for i := len(lines) - 1; i >= 0; i-- {
		if l := strings.TrimSpace(lines[i]); l != "" {
			return l
		}
	}
	return ""
}

func (s *Server) status(ctx context.Context) (*status, error) {
	ctx, cancel := context.WithTimeout(ctx, 6*time.Second)
	defer cancel()
	out, err := s.run(ctx, "status", "--json")
	// `tailscale status` exits non-zero while logged out but still prints the JSON.
	var st status
	if jerr := json.Unmarshal(out, &st); jerr != nil {
		if err != nil {
			return nil, err
		}
		return nil, jerr
	}
	return &st, nil
}

// State reads tailscaled and the sign-in in progress and says what the page should show.
func (s *Server) State(ctx context.Context, requestHost string) State {
	out := State{AppName: s.cfg.AppName, AppPort: s.cfg.AppPort, LoginPort: s.cfg.LoginPort}
	st, err := s.status(ctx)
	s.mu.Lock()
	running, upURL, failed := s.up != nil, s.upURL, s.failed
	s.mu.Unlock()
	switch {
	case err != nil:
		out.Stage, out.Reason = "failed", "Tailscale is not answering on this device: "+err.Error()
	case st.BackendState == "Running":
		out.Stage = "joined"
		if st.CurrentTailnet != nil {
			out.Tailnet = st.CurrentTailnet.Name
		}
		if st.Self != nil && len(st.Self.TailscaleIPs) > 0 {
			out.Address = st.Self.TailscaleIPs[0]
		}
		out.Links = s.verifiedLinks(ctx, out.Address, requestHost)
	case failed != "":
		out.Stage, out.Reason = "failed", failed
	case running || st.AuthURL != "":
		out.Stage = "waiting"
		out.AuthURL = st.AuthURL
		if out.AuthURL == "" {
			out.AuthURL = upURL
		}
	default:
		out.Stage = "ready"
	}
	if out.AuthURL != "" && !strings.HasPrefix(out.AuthURL, "https://") {
		out.AuthURL = "" // only Tailscale's own https sign-in page is ever linked
	}
	return out
}

// verifiedLinks tries the app on its tailnet address and on the local network address this page was reached on, and
// lists each only if it answered.
func (s *Server) verifiedLinks(ctx context.Context, tailnetIP, requestHost string) []Link {
	var links []Link
	try := func(label, host string) {
		if host == "" {
			return
		}
		u := "http://" + net.JoinHostPort(host, strconv.Itoa(s.cfg.AppPort)) + "/"
		// a result is reused for a few seconds, so the page's polling does not hammer the app
		s.mu.Lock()
		c, seen := s.checked[u]
		s.mu.Unlock()
		if !seen || time.Since(c.at) > 8*time.Second {
			c = checkedLink{at: time.Now()}
			req, _ := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
			if resp, err := s.http.Do(req); err == nil {
				resp.Body.Close()
				c.ok = resp.StatusCode < 500
			}
			s.mu.Lock()
			if s.checked == nil {
				s.checked = map[string]checkedLink{}
			}
			s.checked[u] = c
			s.mu.Unlock()
		}
		if c.ok {
			links = append(links, Link{Label: label, URL: u})
		}
	}
	try(s.cfg.AppName+" on your Tailscale network", tailnetIP)
	if h, _, err := net.SplitHostPort(requestHost); err == nil && h != tailnetIP {
		if ip := net.ParseIP(h); ip != nil && privateOrLocal(ip) && !ip.IsLoopback() {
			try(s.cfg.AppName+" on your local network", h)
		}
	}
	return links
}

// Start begins Tailscale's browser sign-in. The person finishes it on Tailscale's page; nothing secret passes here.
func (s *Server) Start() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.up != nil {
		return nil
	}
	args := []string{"--socket=" + s.cfg.Socket, "up", "--json", "--accept-dns=false", "--timeout=15m"}
	if s.cfg.Hostname != "" {
		args = append(args, "--hostname="+s.cfg.Hostname)
	}
	cmd := exec.Command(s.cfg.Tailscale, args...)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	var errb bytes.Buffer
	cmd.Stderr = &errb
	if err := cmd.Start(); err != nil {
		return err
	}
	s.up, s.upURL, s.failed, s.started = cmd, "", "", time.Now()
	go func() {
		sc := bufio.NewScanner(stdout)
		var buf strings.Builder
		for sc.Scan() {
			buf.WriteString(sc.Text())
			var v struct{ AuthURL string }
			if json.Unmarshal([]byte(buf.String()), &v) == nil {
				buf.Reset()
				if strings.HasPrefix(v.AuthURL, "https://") {
					s.mu.Lock()
					s.upURL = v.AuthURL
					s.mu.Unlock()
				}
			}
		}
		werr := cmd.Wait()
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.up != cmd {
			return // cancelled
		}
		s.up = nil
		if werr != nil {
			reason := lastLine(errb.String())
			if reason == "" {
				reason = werr.Error()
			}
			s.failed = reason
		}
	}()
	return nil
}

// Cancel stops a sign-in in progress. Nothing was saved, so there is nothing to undo.
func (s *Server) Cancel() {
	s.mu.Lock()
	cmd := s.up
	s.up, s.upURL, s.failed = nil, "", ""
	s.mu.Unlock()
	if cmd != nil && cmd.Process != nil {
		_ = cmd.Process.Kill()
	}
}

// SignOut logs this device out of the tailnet.
func (s *Server) SignOut(ctx context.Context) error {
	s.Cancel()
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	_, err := s.run(ctx, "logout")
	return err
}

// ---------------------------------------------------------------- who may ask

var tailnetRange = mustCIDR("100.64.0.0/10")
var tailnetRange6 = mustCIDR("fd7a:115c:a1e0::/48")

func mustCIDR(s string) *net.IPNet {
	_, n, err := net.ParseCIDR(s)
	if err != nil {
		panic(err)
	}
	return n
}

// privateOrLocal is true for loopback, private (RFC 1918 and unique local), link-local and Tailscale addresses.
func privateOrLocal(ip net.IP) bool {
	return ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || tailnetRange.Contains(ip) || tailnetRange6.Contains(ip)
}

// localOnly refuses any request that did not come from this machine, the local network or the tailnet.
func localOnly(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _, err := net.SplitHostPort(r.RemoteAddr)
		ip := net.ParseIP(host)
		if err != nil || ip == nil || !privateOrLocal(ip) {
			http.Error(w, "This sign-in page answers only on the local network.", http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// sameOrigin makes every change come from this page itself: a custom header a cross-site form cannot send, and an
// Origin, when the browser sends one, naming this host.
func sameOrigin(r *http.Request) bool {
	if r.Header.Get("X-Sign-In-Page") != "1" {
		return false
	}
	if o := r.Header.Get("Origin"); o != "" && o != "http://"+r.Host && o != "https://"+r.Host {
		return false
	}
	return true
}

func headers(w http.ResponseWriter) {
	h := w.Header()
	h.Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("Cache-Control", "no-store")
}

// Handler serves the page and its small API.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		headers(w)
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		page := strings.NewReplacer(
			"{{APP_NAME}}", html.EscapeString(s.cfg.AppName),
			"{{APP_PORT}}", strconv.Itoa(s.cfg.AppPort),
			"{{LOGIN_PORT}}", strconv.Itoa(s.cfg.LoginPort),
		).Replace(pageHTML)
		_, _ = w.Write([]byte(page))
	})
	mux.HandleFunc("/app.js", func(w http.ResponseWriter, r *http.Request) {
		headers(w)
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		_, _ = w.Write([]byte(appJS))
	})
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		headers(w)
		_, _ = w.Write([]byte("ok"))
	})
	mux.HandleFunc("/api/state", func(w http.ResponseWriter, r *http.Request) {
		headers(w)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(s.State(r.Context(), r.Host))
	})
	post := func(path string, act func(*http.Request) error) {
		mux.HandleFunc(path, func(w http.ResponseWriter, r *http.Request) {
			headers(w)
			if r.Method != http.MethodPost {
				http.Error(w, "use POST", http.StatusMethodNotAllowed)
				return
			}
			if !sameOrigin(r) {
				http.Error(w, "refused: not from this sign-in page", http.StatusForbidden)
				return
			}
			if err := act(r); err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			w.WriteHeader(http.StatusNoContent)
		})
	}
	post("/api/start", func(*http.Request) error { return s.Start() })
	post("/api/cancel", func(*http.Request) error { s.Cancel(); return nil })
	post("/api/signout", func(r *http.Request) error { return s.SignOut(r.Context()) })
	return localOnly(mux)
}

func main() {
	cfg, err := configFromEnv()
	if err != nil {
		log.Fatalf("tailscale-login: %v", err)
	}
	s := NewServer(cfg)
	addr := ":" + strconv.Itoa(cfg.LoginPort)
	log.Printf("tailscale-login: sign-in page for %s on port %d (app on port %d)", cfg.AppName, cfg.LoginPort, cfg.AppPort)
	srv := &http.Server{Addr: addr, Handler: s.Handler(), ReadHeaderTimeout: 10 * time.Second}
	log.Fatal(srv.ListenAndServe())
}
