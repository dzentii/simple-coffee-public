import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SiteDialogService } from '../../services/site-dialog.service';

@Component({
  selector: 'app-site-dialog',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './site-dialog.component.html',
  styleUrl: './site-dialog.component.scss',
})
export class SiteDialogComponent {
  readonly dialogService = inject(SiteDialogService);
  promptValue = '';
  private lastDialogKey = '';

  get state() {
    const state = this.dialogService.getCurrentState();
    if (!state) {
      this.lastDialogKey = '';
      this.promptValue = '';
      return null;
    }

    const key = `${state.type}::${state.message}::${state.title}`;
    if (this.lastDialogKey !== key) {
      this.lastDialogKey = key;
      this.promptValue = state.defaultValue || '';
    }

    return state;
  }

  onConfirm(): void {
    const state = this.state;
    if (!state) {
      return;
    }

    if (state.type === 'prompt') {
      this.dialogService.resolve(this.promptValue);
      return;
    }

    this.dialogService.resolve(true);
  }

  onCancel(): void {
    const state = this.state;
    if (!state) {
      return;
    }

    if (state.type === 'alert') {
      this.dialogService.resolve();
      return;
    }

    if (state.type === 'prompt') {
      this.dialogService.resolve(null);
      return;
    }

    this.dialogService.resolve(false);
  }

  onBackdropClick(event: MouseEvent): void {
    if (event.target !== event.currentTarget) {
      return;
    }
    this.onCancel();
  }

  syncPromptValue(value: string): void {
    this.promptValue = value;
  }
}
