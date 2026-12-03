import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import RouterTab from "../views/tabs/Router/index.vue";
import * as pageBridge from "../utils/pageBridge.js";

vi.mock("../utils/pageBridge.js", () => ({
  inspectUi5Router: vi.fn(),
  navigateUi5Hash: vi.fn(),
  clearNavHistory: vi.fn(),
}));

describe("Router & Navigation Inspector Tab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("loads router config, routes, targets, active route, and navigation history", async () => {
    pageBridge.inspectUi5Router.mockResolvedValue({
      ok: true,
      currentHash: "#/detail/42",
      routers: [
        {
          componentId: "comp-0",
          componentName: "my.app.Component",
          config: { viewType: "XML", async: true },
          routes: [
            { name: "main", pattern: "", target: "main", greedy: false },
            { name: "detail", pattern: "detail/{id}", target: "detail", greedy: false },
          ],
          targets: [
            {
              name: "detail",
              viewName: "Detail",
              controlId: "app",
              controlAggregation: "pages",
            },
          ],
          matchedRoute: { name: "detail", arguments: { id: "42" } },
        },
      ],
      history: [
        {
          id: 1,
          timestamp: 1700000000000,
          routeName: "detail",
          hash: "detail/42",
          arguments: { id: "42" },
          bypassed: false,
        },
      ],
    });
    pageBridge.navigateUi5Hash.mockResolvedValue({ ok: true });
    pageBridge.clearNavHistory.mockResolvedValue({ ok: true });

    const wrapper = mount(RouterTab);
    await wrapper.find("button").trigger("click");
    await flushPromises();

    expect(wrapper.text()).toContain("#/detail/42");
    expect(wrapper.text()).toContain("detail");
    expect(wrapper.text()).toContain("detail/{id}");

    // Switch to Targets sub-tab
    const subTabs = wrapper.findAll("button").filter((b) => b.text().includes("Targets"));
    await subTabs[0].trigger("click");
    expect(wrapper.text()).toContain("Detail");

    // Switch to History sub-tab
    const historyTab = wrapper.findAll("button").filter((b) => b.text().includes("Histórico"));
    await historyTab[0].trigger("click");
    expect(wrapper.text()).toContain("detail/42");

    // Navigate to hash
    await wrapper.find('input[type="text"]').setValue("/main");
    const goBtn = wrapper.findAll("button").filter((b) => b.text() === "Ir");
    await goBtn[0].trigger("click");
    expect(pageBridge.navigateUi5Hash).toHaveBeenCalledWith({ hash: "/main" });
  });
});
