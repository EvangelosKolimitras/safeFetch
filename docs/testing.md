# Testing

Give a client `mockFetch()` in place of `fetch()`. Each way a request can fail is then one line, and no server is needed:

```ts
import { mockFetch } from "@osofos/safefetch/testing";

const mock = mockFetch();
const api = createClient({ baseUrl: "/api", fetch: mock });

mock.on("GET /users/:id").reply(200, { id: 1, name: "Ada" });
mock.on("POST /users").reply(422, { fields: ["name"] });
mock.on("GET /reports").fail("timeout");
```

An endpoint knows its route: `mock.on(getUser.route)`.

Streams have answers of their own. After the last one the server says that there is no more, so the loop ends:

```ts
mock.on("GET /prices").events([{ event: "price", data: { amount: 1 } }]);
mock.on("GET /export").lines([{ id: 1 }, { id: 2 }], { cut: true });    // then the connection breaks off
```

A failed try doesn't wait here, and a request nobody set up fails the test.
