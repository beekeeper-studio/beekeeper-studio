<div align="center">
	<br />
	<p>
		<img src="../studio/src/assets/logo.svg" width="96" alt="Beekeeper Studio" />
	</p>
	<h1>@beekeeperstudio/rpc</h1>
	<br />
	<p>
		<a href="https://github.com/beekeeper-studio/beekeeper-studio/blob/master/LICENSE.md"><img src="https://img.shields.io/badge/license-GPL--3.0-blue.svg" alt="License: GPL-3.0" /></a>
		<a href="https://github.com/beekeeper-studio/beekeeper-studio"><img src="https://img.shields.io/github/stars/beekeeper-studio/beekeeper-studio?style=flat" alt="GitHub stars" /></a>
	</p>
</div>

## About

`@beekeeperstudio/rpc` is the JSON-RPC layer behind the Beekeeper Studio CLI socket: the wire protocol and its types, `RpcClient` and `RpcServer`, the socket ports and the socket path. Scripts should use [`@beekeeperstudio/client`](../client/README.md) instead.

## Lifecycle

```
Client sends a request
  → onRequest
  → beforeValidation
  → params are checked against `paramsSchema` or McpTool.inputSchema
  → >>method handler runs<<
  → afterRequest
  → reply is sent to the client
```

## Contributing

Run the tests and the type check from this folder:

```sh
pnpm test
pnpm typecheck
```
