import { _compileUnsafe } from 'css-select';
import { parse as parseSelector } from 'css-what';
import type { Selector } from 'css-what';
import { SelectorType } from 'css-what';
import HTMLElement from './nodes/html';
import Matcher from './matcher';
import QueryIndex from './query-index';

// css-select 7 changed how some pseudo-classes match. These overrides keep the
// css-select 5 behavior, so the upgrade does not change query results:
// - :empty - css-select 7 also matches elements that contain only whitespace text.
// - :enabled - css-select 7 only matches form elements.
const pseudos = {
	empty(elem: HTMLElement) {
		return !Matcher.getChildren(elem).some((child) => Matcher.isTag(child) || Matcher.getText(child) !== '');
	},
	enabled: ':not(:disabled)'
};

/**
 * Compiled-query cache shared across documents. css-select re-parses and re-compiles a
 * selector string on every call. The compiled function only closes over the adapter/options,
 * which are constant here, so the result is safe to reuse for identical selector strings.
 */
interface CompiledQuery {
	test: (elem: HTMLElement) => boolean;
	shouldTestNextSiblings: boolean;
}

const compileCache = new Map<string, CompiledQuery>();
const COMPILE_CACHE_LIMIT = 1000;

export const selectOptions: { xmlMode: boolean; adapter: typeof Matcher; pseudos: typeof pseudos } = {
	xmlMode: true,
	adapter: Matcher,
	pseudos
};

export function compileSelector(selector: string): { tokens: Selector[][]; query: CompiledQuery } {
	const cached = compileCache.get(selector);
	if (cached) return { tokens: parseSelector(selector), query: cached };
	const tokens = parseSelector(selector);
	const compiled = _compileUnsafe<HTMLElement, HTMLElement>(selector, selectOptions as never) as unknown as CompiledQuery;
	const query: CompiledQuery = {
		test: compiled as unknown as (elem: HTMLElement) => boolean,
		shouldTestNextSiblings: compiled.shouldTestNextSiblings === true
	};
	if (compileCache.size >= COMPILE_CACHE_LIMIT) {
		// Drop the oldest entry to bound memory for workloads with many distinct selectors.
		const oldest = compileCache.keys().next().value as string;
		compileCache.delete(oldest);
	}
	compileCache.set(selector, query);
	return { tokens, query };
}

/**
 * Pick an indexed candidate bucket for a selector so the compiled matcher only runs over
 * elements that could possibly match, instead of every element in the document. Returns null
 * when the selector uses machinery the index does not model (pseudo-classes, arbitrary
 * attributes, sibling combinators, comma groups); the caller then falls back to the full
 * css-select engine, which stays correct.
 */
export function candidateElements(tokens: Selector[][], index: QueryIndex): HTMLElement[] | null {
	// A union of comma groups needs document-order merging across buckets. The index buckets
	// are ordered, but a generic merge is only safe for parsed documents (new nodes have no
	// source range), so leave multi-group selectors to the engine.
	if (tokens.length !== 1) return null;
	const [group] = tokens;
	// The compiled matcher tests the whole selector (including ancestor combinators) against a
	// candidate, so candidates must be elements matching the *last* (rightmost) constraint,
	// i.e. the subject of the selector. Track the latest indexable bucket rather than the
	// smallest one; picking `dl` for `dl > dt` would test the matcher on ancestors and miss all.
	let candidates: HTMLElement[] | null = null;
	for (const token of group) {
		switch (token.type) {
			case SelectorType.Descendant:
			case SelectorType.Child:
				continue;
			case SelectorType.Tag: {
				if (token.namespace != null) return null;
				candidates = index.getByTag(token.name);
				break;
			}
			case SelectorType.Universal:
				// `*` matches everything; only useful as the sole constraint.
				candidates = index.getAll();
				break;
			case SelectorType.Attribute:
				// Only id/class equality can be served from a bucket; other attribute tests
				// (existence, substring, arbitrary names) need the generic engine.
				if (token.namespace != null) return null;
				if (token.name === 'id' && token.action === 'equals') {
					candidates = index.getById(token.value);
				} else if (token.name === 'class' && token.action === 'element') {
					candidates = index.getByClass(token.value);
				} else {
					return null;
				}
				break;
			default:
				// Pseudo-classes, sibling/adjacent combinators, etc. need the generic engine.
				return null;
		}
	}
	return candidates ?? index.getAll();
}
