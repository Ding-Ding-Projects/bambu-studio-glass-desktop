# The universal private network sign-in page, built on the Tailscale image so the tailscale command line is present.
# It talks to tailscaled in the Tailscale container through the shared socket volume.
ARG GO_IMAGE=golang:1.24-alpine
ARG TAILSCALE_IMAGE=tailscale/tailscale:stable

FROM ${GO_IMAGE} AS build
WORKDIR /src
COPY go.mod main.go page.html app.js ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/tailscale-login .

FROM ${TAILSCALE_IMAGE}
COPY --from=build /out/tailscale-login /usr/local/bin/tailscale-login
ENV LOGIN_PORT=8099 TS_SOCKET=/var/run/tailscale/tailscaled.sock
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD wget -qO- "http://127.0.0.1:${LOGIN_PORT}/health" || exit 1
ENTRYPOINT ["/usr/local/bin/tailscale-login"]
