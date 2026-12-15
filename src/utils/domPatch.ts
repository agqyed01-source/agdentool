// Prevent React crashes caused by browser auto-translation (e.g., Chrome/Google Translate)
// or extensions wrapping/replacing DOM text nodes outside React's control.
// See: https://github.com/facebook/react/issues/11538

const PATCH_FLAG = '__agdentool_dom_patched__';

export function installDomTranslatePatch(): void {
  if (typeof window === 'undefined' || typeof Node !== 'function' || !Node.prototype) {
    return;
  }

  const win = window as unknown as Record<string, boolean>;
  if (win[PATCH_FLAG]) {
    return;
  }
  win[PATCH_FLAG] = true;

  const originalRemoveChild = Node.prototype.removeChild;
  Node.prototype.removeChild = function <T extends Node>(child: T): T {
    if (child && child.parentNode !== this) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn(
          '[DOM Patch] Skipped removeChild on a node modified outside React (likely browser translate or extension).',
          child,
          this
        );
      }
      return child;
    }
    return originalRemoveChild.call(this, child) as T;
  };

  const originalInsertBefore = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function <T extends Node>(newNode: T, referenceNode: Node | null): T {
    if (referenceNode && referenceNode.parentNode !== this) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn(
          '[DOM Patch] Adjusted insertBefore for a reference node modified outside React (likely browser translate or extension).',
          referenceNode,
          this
        );
      }
      try {
        return originalInsertBefore.call(this, newNode, null) as T;
      } catch {
        return newNode;
      }
    }
    return originalInsertBefore.call(this, newNode, referenceNode) as T;
  };
}

installDomTranslatePatch();
