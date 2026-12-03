import http from "node:http";

import { probeLoopbackPortAvailability } from "../../src/setup/run-setup.js";

const MAX_ALLOCATION_ATTEMPTS = 12;

/**
 * Bind ephemeral loopback listeners, read assigned ports, release them, and
 * confirm each port is still bindable using the same probe the CLI uses.
 */
export async function allocateFreeLoopbackPorts(
  count: number,
): Promise<number[]> {
  if (count < 1) {
    throw new Error("Must allocate at least one loopback port.");
  }

  for (let attempt = 0; attempt < MAX_ALLOCATION_ATTEMPTS; attempt += 1) {
    const ports = await reserveDistinctEphemeralPorts(count);
    const verified = await Promise.all(
      ports.map(async (port) => {
        const probe = await probeLoopbackPortAvailability(port);
        return probe.kind === "available";
      }),
    );
    if (verified.every(Boolean)) {
      return ports;
    }
  }

  throw new Error(
    `Could not allocate ${String(count)} verified free loopback port(s) after ${String(MAX_ALLOCATION_ATTEMPTS)} attempts.`,
  );
}

async function reserveDistinctEphemeralPorts(count: number): Promise<number[]> {
  const servers: http.Server[] = [];
  const ports: number[] = [];

  try {
    while (ports.length < count) {
      const server = http.createServer((_request, response) => {
        response.writeHead(200).end();
      });
      const port = await listenEphemeral(server);
      if (ports.includes(port)) {
        await closeServer(server);
        continue;
      }
      ports.push(port);
      servers.push(server);
    }
    return [...ports];
  } finally {
    await Promise.all(servers.map((server) => closeServer(server)));
  }
}

async function listenEphemeral(server: http.Server): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Failed to bind ephemeral loopback port.");
  }
  return address.port;
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

export async function holdLoopbackPort(
  port: number,
  servers: http.Server[],
): Promise<void> {
  const server = http.createServer((_request, response) => {
    response.writeHead(200).end();
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  servers.push(server);
}
