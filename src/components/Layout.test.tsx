import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Layout } from "./Layout";

describe("<Layout> theme badge", () => {
  it("shows the badge next to the logo", () => {
    render(
      <Layout badge="Yılbaşı Özel">
        <p>içerik</p>
      </Layout>,
    );
    const badge = screen.getByText("Yılbaşı Özel");
    expect(badge.closest(".layout__brand")?.querySelector(".layout__logo")).not.toBeNull();
  });

  it("renders no badge by default", () => {
    const { container } = render(
      <Layout>
        <p>içerik</p>
      </Layout>,
    );
    expect(container.querySelector(".layout__badge")).toBeNull();
  });

  it("hides the badge together with the logo", () => {
    const { container } = render(
      <Layout badge="Yılbaşı Özel" showLogo={false} aside={<span>x</span>}>
        <p>içerik</p>
      </Layout>,
    );
    expect(container.querySelector(".layout__badge")).toBeNull();
  });
});
