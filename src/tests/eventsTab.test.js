import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import EventsTab from "../views/tabs/Events/index.vue";
import * as pageBridge from "../utils/pageBridge.js";

vi.mock("../utils/pageBridge.js", () => ({
  startEventCapture: vi.fn(),
  stopEventCapture: vi.fn(),
  getCapturedEvents: vi.fn(),
  clearCapturedEvents: vi.fn(),
}));

describe("Events & Lifecycle Tab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("starts capture, polls events, filters by search, and clears", async () => {
    pageBridge.startEventCapture.mockResolvedValue({ ok: true, capturing: true });
    pageBridge.getCapturedEvents.mockResolvedValue({
      ok: true,
      capturing: true,
      events: [
        {
          id: 1,
          timestamp: 1700000000000,
          eventName: "press",
          controlId: "__button0",
          controlType: "sap.m.Button",
          parameters: { id: "__button0" },
        },
        {
          id: 2,
          timestamp: 1700000001000,
          eventName: "change",
          controlId: "__input1",
          controlType: "sap.m.Input",
          parameters: { value: "abc" },
        },
      ],
    });
    pageBridge.stopEventCapture.mockResolvedValue({ ok: true, capturing: false });
    pageBridge.clearCapturedEvents.mockResolvedValue({ ok: true });

    const wrapper = mount(EventsTab);
    expect(wrapper.text()).toContain("Iniciar Captura");

    await wrapper.find("button").trigger("click");
    await flushPromises();

    expect(pageBridge.startEventCapture).toHaveBeenCalledTimes(1);
    expect(wrapper.text()).toContain("Pausar Captura");
    expect(wrapper.text()).toContain("__button0");
    expect(wrapper.text()).toContain("__input1");

    // Select an event to inspect parameters
    await wrapper.findAll("tbody tr")[1].trigger("click");
    expect(wrapper.text()).toContain('"value": "abc"');

    // Filter by search
    await wrapper.find('input[type="text"]').setValue("button0");
    expect(wrapper.findAll("tbody tr")).toHaveLength(1);

    // Clear
    await wrapper.findAll("button")[1].trigger("click");
    await flushPromises();
    expect(pageBridge.clearCapturedEvents).toHaveBeenCalledTimes(1);
    expect(wrapper.findAll("tbody tr")).toHaveLength(0);

    // Stop capture on unmount
    wrapper.unmount();
  });
});
