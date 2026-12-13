# Hosted Glass HTTP requests

Import [Hosted Glass into Postman](hosted-glass.postman_collection.json).
Use a disposable local Glass instance with a data directory dedicated to the
fixture. The collection accepts a literal `127.0.0.1` origin and disables automatic
redirects. The default runner sends two requests, **Health** and **Session and
setup state**. The script skips each remaining request until its example is
enabled. Use a Postman client that supports `pm.execution.skipRequest()`.

## Explore a local fixture

1. Set `glassBaseUrl` to the local listener, with no trailing slash. The shipped
   default is `http://127.0.0.1:8080`. For local TLS, use a certificate the client
   trusts for that loopback address.
2. Request **Health**, then **Session and setup state**. A new local fixture
   reports that first-owner setup is required. The protected owner check
   answers 401 until a session exists.
3. Define `glassUsername` and `glassPassword` as private local values in your
   client. Send **Register the first owner** individually with
   `glassAllowRegistration=true` on a fresh fixture, or **Sign in as the owner**
   with `glassAllowLogin=true` on an existing fixture. Both switches default to
   false. The script skips these requests unless both fields pass its basic
   validation. Reset the appropriate switch immediately afterward.
4. Keep Postman's cookie jar enabled so the local instance's HttpOnly cookie
   accompanies subsequent requests. Send **Session and setup state** again.
   Set the private local variable `glassCsrf` to the `csrf` value in that
   authenticated response. Use that same session's value for POST actions.
   Keep local authentication values out of synced examples, shared environments
   and exported run results.
5. Set `glassAuthenticatedReads=true` to use the optional authenticated read
   recipes. **Read engine and selection state**, **List slicing profiles**, and
   **Read printer preset settings** use `POST /api/actions` with
   `{"action":"…","args":[…]}`. The preset request uses the name you set in
   `glassProfileName`. An instance without the full engine explains why its
   profile list is unavailable.
6. To create an isolated disposable file, set `glassAllowWrites=true` and
   send **Upload a small text fixture** individually. The name and content come
   from `glassUploadName` and `glassUploadText`. Or send **Save a new empty
   plate layout** to generate a separate 3MF. Either response supplies a
   scoped `path` value. Supply that complete value as `glassFileRef` for
   **Download a known fixture**. Requests with an unavailable reference answer
   404. Reset the write switch after the manual request.
7. With `glassAllowEvents=true`, **Observe authenticated events** opens a
   `text/event-stream`. Stop the request when finished. Leave this switch off
   in collection runs.
8. Send **Sign out of this instance** individually with `glassAllowWrites=true`.
   It returns 204, clears only this instance's cookie, and revokes the matching
   session. Clear the private local CSRF and sign-in values when finished.

A 401 calls for a new session. A 403 on POST means the request origin or CSRF
value did not authorize it. A 409 on registration means the instance already
has an owner. The collection contains no printer, monitor, shell, or deployment
requests. See the [master request index](../../docs/api/README.md) for the
separate door monitor API.
