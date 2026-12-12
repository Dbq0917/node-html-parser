import HTMLElement from './nodes/html';
import Node from './nodes/node';
import NodeType from './nodes/type';

/**
 * Per-document query index.
 *
 * Repeated `querySelectorAll`/`querySelector` calls on a large document otherwise re-walk
 * every node for every call. Building the index once turns the common selectors (tag, id,
 * class and compounds/descendants of them) into a scan of a small candidate bucket, so 500
 * queries on a 120k-node document stay in the low milliseconds.
 *
 * The index is versioned: every structural or attribute mutation bumps the document
 * revision, which invalidates the cached buckets lazily on the next query.
 */
export default class QueryIndex {
	public revision = 0;
	private all: HTMLElement[] | null = null;
	private byTag = new Map<string, HTMLElement[]>();
	private byId = new Map<string, HTMLElement[]>();
	private byClass = new Map<string, HTMLElement[]>();
	/**
	 * Result cache for repeated identical queries. Keyed by selector string; cleared together
	 * with the buckets whenever the document is mutated. The same selector asked hundreds of
	 * times then costs one O(1) map lookup instead of re-walking candidate buckets each call.
	 */
	private resultCache = new Map<string, HTMLElement[]>();
	private firstCache = new Map<string, HTMLElement | null>();

	public constructor(private readonly root: HTMLElement) {}

	public invalidate() {
		this.revision++;
		this.all = null;
		this.byTag.clear();
		this.byId.clear();
		this.byClass.clear();
		this.resultCache.clear();
		this.firstCache.clear();
	}

	public getCachedResult(selector: string): HTMLElement[] | undefined {
		return this.resultCache.get(selector);
	}

	public setCachedResult(selector: string, result: HTMLElement[]): HTMLElement[] {
		if (this.resultCache.size >= RESULT_CACHE_LIMIT) this.resultCache.clear();
		this.resultCache.set(selector, result);
		return result;
	}

	public getCachedFirst(selector: string): HTMLElement | null | undefined {
		return this.firstCache.get(selector);
	}

	public setCachedFirst(selector: string, result: HTMLElement | null): HTMLElement | null {
		if (this.firstCache.size >= RESULT_CACHE_LIMIT) this.firstCache.clear();
		this.firstCache.set(selector, result);
		return result;
	}

	private build() {
		const all: HTMLElement[] = [];
		const byTag = new Map<string, HTMLElement[]>();
		const byId = new Map<string, HTMLElement[]>();
		const byClass = new Map<string, HTMLElement[]>();
		const stack: Node[] = [this.root];
		while (stack.length > 0) {
			const node = stack.pop() as Node;
			const children = node.childNodes;
			// Push in reverse so document order is retained when popped from the stack.
			for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
			if (node.nodeType !== NodeType.ELEMENT_NODE || node === this.root) continue;
			const element = node as HTMLElement;
			all.push(element);
			const name = element.rawTagName.toLowerCase();
			pushBucket(byTag, name, element);
			if (element.id) pushBucket(byId, element.id, element);
			const classList = element.classList.value;
			for (let i = 0; i < classList.length; i++) pushBucket(byClass, classList[i], element);
		}
		this.all = all;
		this.byTag = byTag;
		this.byId = byId;
		this.byClass = byClass;
	}

	private ensure() {
		if (this.all === null) this.build();
	}

	public getAll(): HTMLElement[] {
		this.ensure();
		return this.all as HTMLElement[];
	}

	public getByTag(name: string): HTMLElement[] {
		this.ensure();
		return this.byTag.get(name.toLowerCase()) ?? EMPTY;
	}

	public getById(id: string): HTMLElement[] {
		this.ensure();
		return this.byId.get(id) ?? EMPTY;
	}

	public getByClass(name: string): HTMLElement[] {
		this.ensure();
		return this.byClass.get(name) ?? EMPTY;
	}
}

const EMPTY: HTMLElement[] = [];
const RESULT_CACHE_LIMIT = 500;

function pushBucket(map: Map<string, HTMLElement[]>, key: string, element: HTMLElement) {
	const bucket = map.get(key);
	if (bucket) bucket.push(element);
	else map.set(key, [element]);
}

/**
 * Stores one {@link QueryIndex} per document root without adding a field to every node.
 * A root that is garbage collected releases its index automatically.
 */
const indexes = new WeakMap<HTMLElement, QueryIndex>();

export function getQueryIndex(root: HTMLElement): QueryIndex {
	let index = indexes.get(root);
	if (!index) {
		index = new QueryIndex(root);
		indexes.set(root, index);
	}
	return index;
}
