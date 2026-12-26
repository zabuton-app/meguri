// Regression test: the screen-reader labels of the shadcn dialog and carousel follow the UI language (#691).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from "@/components/ui/carousel";
import { renderWithProviders } from "@/test/renderWithProviders";

describe("screen-reader labels in the UI language", () => {
  beforeEach(() => {
    localStorage.setItem("meguri.lang", "fr");
  });
  afterEach(() => {
    localStorage.clear();
  });

  it("labels the dialog close button in French", () => {
    renderWithProviders(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Title</DialogTitle>
          <DialogDescription>Body</DialogDescription>
        </DialogContent>
      </Dialog>,
    );
    expect(screen.getByRole("button", { name: "Fermer" })).toBeTruthy();
  });

  it("labels the carousel arrows in French", () => {
    renderWithProviders(
      <Carousel>
        <CarouselContent>
          <CarouselItem>One</CarouselItem>
          <CarouselItem>Two</CarouselItem>
        </CarouselContent>
        <CarouselPrevious />
        <CarouselNext />
      </Carousel>,
    );
    expect(
      screen.getByRole("button", { name: "Diapositive précédente" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Diapositive suivante" }),
    ).toBeTruthy();
  });
});
