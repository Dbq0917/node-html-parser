import { decodeHTML, encode } from 'entities';
import NodeType from './type';
import HTMLElement from './html';

/**
 * Node Class as base class for TextNode and HTMLElement.
 */
export default abstract class Node {
	abstract rawTagName: string;
	abstract nodeType: NodeType;
	public childNodes = [] as Node[];
	public range: readonly [number, number];
	abstract text: string;
	abstract rawText: string;
	// abstract get rawText(): string;
	abstract toString(): string;
	abstract clone(): Node;
	public constructor(
		public parentNode = null as HTMLElement | null,
		range?: [number, number]
	) {
		Object.defineProperty(this, 'range', {
			enumerable: false,
			writable: true,
			configurable: true,
			value: range ?? [-1, -1]
		});
	}
	/**
	 * Remove current node
	 */
	public remove() {
		if (this.parentNode) {
			const children = this.parentNode.childNodes;
			this.parentNode.childNodes = children.filter((child) => {
				return this !== child;
			});
			const parent = this.parentNode;
			this.parentNode = null;
			if (typeof (parent as { invalidateQueryIndex?: () => void }).invalidateQueryIndex === 'function') {
				(parent as { invalidateQueryIndex: () => void }).invalidateQueryIndex();
			}
		}
		return this;
	}
	public get innerText() {
		return this.rawText;
	}
	/**
	 * Walk parent links to the topmost node of the document.
	 * Used to locate the per-document query index from any subtree.
	 */
	public getRootNode(): Node {
		let node: Node = this;
		while (node.parentNode) {
			node = node.parentNode as Node;
		}
		return node;
	}
	/**
	 * Whether `other` is this node itself or one of its descendants.
	 */
	public contains(other: Node | null | undefined): boolean {
		let node = other;
		while (node) {
			if (node === this) return true;
			node = node.parentNode;
		}
		return false;
	}
	public get textContent() {
		return decodeHTML(this.rawText);
	}
	public set textContent(val: string) {
		this.rawText = encode(val);
	}
}
