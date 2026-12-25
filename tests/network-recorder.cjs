// Preload (node --require) that records and refuses every outgoing network connection and DNS
// lookup that isn't loopback. Used by the browser tests (playwright.config.ts puts it in the app
// server's NODE_OPTIONS) to prove that signing in, the dashboard and signing out reach nothing
// outside this machine: no Better Auth telemetry, no Next.js telemetry, nothing else.
// tests/unit/network-recorder.test.ts plants calls to show it catches them.
//
// Writes one JSON line per event to SLATEHOUR_NETWORK_LOG: {"kind":"armed"} when a process loads
// it, then {"kind":"blocked", ...} for each refused attempt. Does nothing without that variable.
"use strict";

const LOG = process.env.SLATEHOUR_NETWORK_LOG;
if (LOG) {
  const fs = require("node:fs");
  const net = require("node:net");
  const tls = require("node:tls");
  const dns = require("node:dns");
  const dgram = require("node:dgram");

  const write = (entry) => {
    try {
      fs.appendFileSync(
        LOG,
        `${JSON.stringify({ pid: process.pid, argv: process.argv.slice(1, 3).join(" "), ...entry })}\n`,
      );
    } catch {
      // Recording must never break the app; a missing log fails the test anyway.
    }
  };

  const isLoopback = (host) => {
    if (host === undefined || host === null || host === "") return true; // Node's default: localhost
    const h = String(host)
      .replace(/^\[|\]$/g, "")
      .toLowerCase();
    return (
      h === "localhost" ||
      h.endsWith(".localhost") ||
      h === "::1" ||
      /^127\./.test(h) ||
      /^::ffff:127\./.test(h) ||
      h === "0.0.0.0"
    );
  };

  const blocked = (kind, target) => {
    write({ kind: "blocked", via: kind, target });
    const error = new Error(`Network recorder refused ${kind} to ${target}`);
    error.code = "ECONNREFUSED";
    return error;
  };

  // net.Socket#connect: every TCP client (http, https, fetch/undici, pg) ends up here.
  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function patchedConnect(...args) {
    let options = args[0];
    if (Array.isArray(options)) options = options[0]; // internal normalized form
    let host;
    let port;
    let path;
    if (options && typeof options === "object") {
      ({ host, port, path } = options);
    } else if (typeof options === "string" && Number.isNaN(Number(options))) {
      path = options;
    } else {
      port = options;
      host = typeof args[1] === "string" ? args[1] : undefined;
    }
    if (!path && !isLoopback(host)) {
      const error = blocked("tcp", `${host}:${port}`);
      process.nextTick(() => this.destroy(error));
      return this;
    }
    return connect.apply(this, args);
  };

  const tlsConnect = tls.connect;
  tls.connect = function patchedTlsConnect(...args) {
    const options = args.find((a) => a && typeof a === "object") ?? {};
    const host =
      options.host ?? options.servername ?? (typeof args[1] === "string" ? args[1] : undefined);
    if (!isLoopback(host) && !options.socket) {
      const socket = new tls.TLSSocket(null);
      const error = blocked("tls", `${host}:${options.port ?? args[0]}`);
      process.nextTick(() => socket.destroy(error));
      return socket;
    }
    return tlsConnect.apply(this, args);
  };

  const lookup = dns.lookup;
  dns.lookup = function patchedLookup(hostname, ...rest) {
    if (!isLoopback(hostname)) {
      const callback = rest.find((a) => typeof a === "function");
      const error = blocked("dns", hostname);
      error.code = "ENOTFOUND";
      if (callback) process.nextTick(() => callback(error));
      return {};
    }
    return lookup.call(this, hostname, ...rest);
  };
  const promiseLookup = dns.promises.lookup;
  dns.promises.lookup = function patchedPromiseLookup(hostname, ...rest) {
    if (!isLoopback(hostname)) {
      const error = blocked("dns", hostname);
      error.code = "ENOTFOUND";
      return Promise.reject(error);
    }
    return promiseLookup.call(this, hostname, ...rest);
  };
  for (const name of ["resolve", "resolve4", "resolve6", "resolveAny"]) {
    const original = dns[name];
    dns[name] = function patchedResolve(hostname, ...rest) {
      if (!isLoopback(hostname)) {
        const callback = rest.find((a) => typeof a === "function");
        const error = blocked("dns", hostname);
        error.code = "ENOTFOUND";
        if (callback) process.nextTick(() => callback(error));
        return undefined;
      }
      return original.call(this, hostname, ...rest);
    };
  }

  const send = dgram.Socket.prototype.send;
  dgram.Socket.prototype.send = function patchedSend(...args) {
    const address = args.find((a, i) => i > 0 && typeof a === "string");
    if (!isLoopback(address)) {
      const callback = args.find((a) => typeof a === "function");
      const error = blocked("udp", address);
      if (callback) process.nextTick(() => callback(error));
      return undefined;
    }
    return send.apply(this, args);
  };

  write({ kind: "armed" });
}
