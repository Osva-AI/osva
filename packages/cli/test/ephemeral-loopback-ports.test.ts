import { describe, expect, it } from "vitest";

import { allocateFreeLoopbackPorts } from "./helpers/ephemeral-loopback-ports.js";
import { probeLoopbackPortAvailability } from "../src/setup/run-setup.js";

describe("ephemeral loopback ports helper", () => {
  it("returns distinct ports that pass the CLI availability probe", async () => {
    const ports = await allocateFreeLoopbackPorts(2);
    expect(ports[0]).not.toBe(ports[1]);
    for (const port of ports) {
      const probe = await probeLoopbackPortAvailability(port);
      expect(probe.kind).toBe("available");
    }
  });
});
