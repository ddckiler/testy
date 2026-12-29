/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS: його підвантажує NODE_OPTIONS=--require */
// Підключається до кожного Node-процесу в e2e (NODE_OPTIONS=--require): будь-яке
// з'єднання не на цей комп'ютер чи локальну мережу — помилка.
const net = require("node:net");
const dns = require("node:dns");

const LOCAL = /^(127\.|::1$|::ffff:127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|localhost$|0\.0\.0\.0$)/;
const blocked = (host) => host && !LOCAL.test(String(host).replace(/^\[|\]$/g, ""));

function fail(host) {
  const err = new Error(`[no-network] спроба вийти в інтернет: ${host}`);
  console.error(err.message);
  if (process.env.TESTY_NO_NETWORK_LOG) require("node:fs").appendFileSync(process.env.TESTY_NO_NETWORK_LOG, `${process.pid} ${host}\n`);
  return err;
}

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const opts = typeof args[0] === "object" && args[0] !== null ? args[0] : { port: args[0], host: typeof args[1] === "string" ? args[1] : undefined };
  if (!opts.path && blocked(opts.host ?? "localhost")) throw fail(opts.host);
  return connect.apply(this, args);
};

const lookup = dns.lookup;
dns.lookup = function (hostname, ...rest) {
  if (blocked(hostname)) {
    const cb = rest.find((x) => typeof x === "function");
    const err = fail(hostname);
    if (cb) return process.nextTick(() => cb(err));
    throw err;
  }
  return lookup.call(this, hostname, ...rest);
};
