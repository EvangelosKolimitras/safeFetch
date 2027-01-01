# Endpoints from an OpenAPI document

If your API has an OpenAPI 3.0 or 3.1 document, you don't have to write any of this:

```sh
npx @osofos/safefetch-openapi api.yaml -o src/api.gen.ts
```

This writes one function for each operation. Each knows what it takes, checks what comes back, and has the shapes of its errors:

```ts
import { createClient } from "@osofos/safefetch";
import { createUser, getUser } from "./api.gen.ts";

const api = createClient({ baseUrl: "https://api.example.com/v1" });

const user = await getUser(api, { params: { id: 1 } });
if (!user.ok) return user.match({ 404: () => "No such user", _: (e) => e.message });

const made = await createUser(api, { json: { name: "Ada" }, timeout: "5s" });
if (!made.ok) return made.match({ 422: (e) => e.data.fields.join(", "), _: (e) => e.message });
```

- Everything is exported with a name, so `User` is both a type and a check. An app only ships the endpoints it uses.
- **Nothing becomes `unknown` without a word.** When the document says something that can't be written as a type, nothing is written, and you see the line. To go on, change the document, or say so: `--unknown "#/components/schemas/Odd"` or `--skip getOdd`.
- `--brand UserId` gives the values of that schema a type of their own. Other text can't take their place, unless `is(UserId, text)` says that it fits.
- `--check` writes nothing, and fails when the file is out of date. Put it in your CI.
- Rules about a value that a type can't hold, such as `maxLength` or `pattern`, are left to the server. An `enum` is checked: a value the document doesn't list is `invalid-data`.
- Whole numbers above 2<sup>53</sup>, which `int64` allows, lose their last digits in `JSON.parse()`, before safeFetch sees them.

## By hand

You can write endpoints without a document too:

```ts
import { endpoint, inputOf } from "@osofos/safefetch/endpoint";

export const createUser = endpoint("POST /users", {
  input: inputOf<{ readonly json: { readonly name: string } }>(),
  schema: User,
  errors: { 422: Invalid },
});
```
