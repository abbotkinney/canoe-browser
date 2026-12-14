# Venice Connect tests

Run with Node.js 20 or newer:

```sh
node --test venice-connect/tests/stateless.test.mjs
```

These deterministic unit tests cover the pure reference core only. They do not exercise Android radio APIs, operator AAA, Passpoint profile installation, or live networks.
