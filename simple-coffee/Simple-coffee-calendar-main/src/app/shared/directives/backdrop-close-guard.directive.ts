import { Directive, ElementRef, HostListener, OnDestroy, OnInit } from '@angular/core';

@Directive({
  selector: '[appBackdropCloseGuard]',
  standalone: true,
})
export class BackdropCloseGuardDirective implements OnInit, OnDestroy {
  private pointerDownStartedInside = false;
  private readonly hostElement: HTMLElement;

  constructor(elementRef: ElementRef<HTMLElement>) {
    this.hostElement = elementRef.nativeElement;
  }

  ngOnInit(): void {
    this.hostElement.addEventListener('click', this.handleClickCapture, true);
  }

  ngOnDestroy(): void {
    this.hostElement.removeEventListener('click', this.handleClickCapture, true);
  }

  @HostListener('pointerdown', ['$event'])
  handlePointerDown(event: PointerEvent): void {
    if (event.target !== this.hostElement) {
      this.pointerDownStartedInside = true;
    }
  }

  @HostListener('document:pointerup')
  handlePointerUp(): void {
    if (!this.pointerDownStartedInside) {
      return;
    }

    window.setTimeout(() => {
      this.pointerDownStartedInside = false;
    }, 0);
  }

  @HostListener('document:pointercancel')
  handlePointerCancel(): void {
    this.pointerDownStartedInside = false;
  }

  private handleClickCapture = (event: MouseEvent): void => {
    if (!this.pointerDownStartedInside) {
      return;
    }

    if (event.target !== this.hostElement) {
      return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();
    event.stopPropagation();
  };
}
