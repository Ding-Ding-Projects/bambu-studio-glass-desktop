# Door monitor API collection

`door-monitor.postman_collection.json` holds every request the door monitor answers, in five folders: health and sign-in, state and live updates, the print queue, history and settings. It is a Postman collection (version 2.1); Insomnia, Bruno and Hoppscotch import it too.

After importing, set these variables:

- `baseUrl`: where the monitor runs, such as `http://192.168.1.20:8790`.
- `monitorPassword`: the password set on its first start. Signed-in requests send it in the `x-monitor-password` header.
- `provisionKey`, `jobId`, `loginToken`: only for the requests that use them.

The file ships with every secret empty.

Do not edit the JSON by hand. It is made from `collection.mjs`:

```
node door-monitor/api/collection.mjs          # write the collection
node door-monitor/api/collection.mjs --check  # fail if it is out of date
```

`door-monitor/server/test/api-collection.test.mjs` checks that every route in `server/src/server.mjs` is in the collection, and sends each request to a real monitor started with an empty data folder.
