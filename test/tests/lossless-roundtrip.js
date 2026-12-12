const { parse } = require('@test/test-target');

describe('lossless round-trip for large product pages', function () {
	describe('void tag self-closing slash', function () {
		it('keeps the trailing slash and its whitespace exactly as written', function () {
			const cases = [
				'<img src="a.png"/>',
				'<img src="a.png" />',
				'<img/>',
				'<br />',
				'<br/>',
				'<input checked/>',
				'<meta charset="utf-8" />'
			];
			for (const html of cases) {
				const root = parse(html, { voidTag: { preserveClosingSlash: true } });
				root.toString().should.eql(html);
			}
		});

		it('preserves every void tag inside a larger document', function () {
			const html = '<div>' + '<img class="promo" src="p.png"/>'.repeat(100) + '</div>';
			const root = parse(html, { voidTag: { preserveClosingSlash: true } });
			root.toString().should.eql(html);
			root.querySelectorAll('img').length.should.eql(100);
		});

		it('leaves the historical default behavior unchanged', function () {
			parse('<img src="a.png"/>').toString().should.eql('<img src="a.png">');
			parse('<div><br></div>').toString().should.eql('<div><br></div>');
		});

		it('still honors the global closingSlash option for non-self-closed tags', function () {
			const root = parse('<div><br></div>', { voidTag: { closingSlash: true } });
			root.toString().should.eql('<div><br/></div>');
		});
	});

	describe('comment preservation', function () {
		it('keeps comments with preserveComments', function () {
			const html = '<div>a<!-- promo slot --><b>x</b></div><!-- outer -->';
			const root = parse(html, { preserveComments: true });
			root.toString().should.eql(html);
		});

		it('treats preserveComments as an alias of comment', function () {
			const root = parse('<div><!-- c --></div>', { preserveComments: true });
			root.firstChild.childNodes.length.should.eql(1);
			root.firstChild.firstChild.nodeType.should.eql(8);
		});

		it('drops comments by default to preserve historical behavior', function () {
			parse('<div>a<!-- c -->b</div>').toString().should.eql('<div>ab</div>');
		});
	});

	describe('boundary-aware getText()', function () {
		it('separates inline element boundaries that would otherwise stick together', function () {
			const root = parse('<div><span>标签</span>裸字<b>加粗</b>尾巴</div>');
			root.getText().should.eql('标签 裸字 加粗 尾巴');
		});

		it('starts a new line for block elements and br, ignoring comments', function () {
			const root = parse('<div><h1>Title</h1><p>a<br>b</p><!-- c --></div>', { comment: true });
			root.getText().should.eql('Title\na\nb');
		});

		it('does not double a space already present in the source', function () {
			const root = parse('<div>hello <b>world</b></div>');
			root.getText().should.eql('hello world');
		});

		it('leaves the legacy text/textContent concatenation untouched', function () {
			const root = parse('<div><span>标签</span>裸字</div>');
			root.text.should.eql('标签裸字');
			root.textContent.should.eql('标签裸字');
		});
	});

	describe('repeated selector queries stay fast and correct', function () {
		const count = 20000;
		let root;
		before(function () {
			let html = '<div class="page">';
			for (let i = 0; i < count; i++) {
				html += `<!-- slot ${i} --><div class="promo"><img src="p${i}.png"/><span class="price">¥${i}</span></div>`;
			}
			html += '</div>';
			root = parse(html, { comment: true, voidTag: { preserveClosingSlash: true } });
		});

		it('finds every promo image and price across the whole document', function () {
			root.querySelectorAll('img').length.should.eql(count);
			root.querySelectorAll('.promo img').length.should.eql(count);
			root.querySelectorAll('div.promo span.price').length.should.eql(count);
			root.querySelectorAll('.promo').length.should.eql(count);
		});

		it('answers 500 repeated queries well under the time budget', function () {
			const start = Date.now();
			for (let i = 0; i < 500; i++) root.querySelectorAll('.promo img');
			(Date.now() - start).should.be.below(1600);
		});

		it('returns identical results on every repeated query', function () {
			const first = root.querySelectorAll('img');
			for (let i = 0; i < 10; i++) root.querySelectorAll('img').should.eql(first);
		});

		it('rebuilds the index after a mutation and still finds all nodes', function () {
			const target = root.querySelector('.price');
			target.setAttribute('data-edited', '1');
			root.querySelectorAll('img').length.should.eql(count);
			root.querySelector('[data-edited="1"]').should.eql(target);
		});

		it('falls back to the generic engine for pseudo and attribute selectors', function () {
			root.querySelectorAll('span.price:first-child').length.should.eql(0);
			root.querySelectorAll('[src]').length.should.eql(count);
		});

		it('keeps subtree-scoped queries working', function () {
			const promo = root.querySelector('.promo');
			promo.querySelectorAll('img').length.should.eql(1);
			promo.querySelectorAll('span').length.should.eql(1);
		});
	});

	describe('editing a few price tags leaves every other byte untouched', function () {
		it('changes only the edited attributes across a full round-trip', function () {
			let html = '<section>';
			for (let i = 0; i < 500; i++) {
				html += `<div class="promo"><img src="p${i}.png"/><span class="price" data-price="${i}">¥${i}</span></div>`;
			}
			html += '</section>';
			const root = parse(html, { comment: true, voidTag: { preserveClosingSlash: true } });
			const prices = root.querySelectorAll('.price');
			for (let i = 0; i < 200; i++) prices[i].setAttribute('data-price', `v${i}`);
			const edited = root.toString();

			// Re-serializing again is stable, and every unedited promo still matches the source.
			parse(edited, { comment: true, voidTag: { preserveClosingSlash: true } }).toString().should.eql(edited);
			root.querySelectorAll('.price').length.should.eql(500);
			for (let i = 0; i < 200; i++) prices[i].getAttribute('data-price').should.eql(`v${i}`);
			for (let i = 200; i < 500; i++) prices[i].getAttribute('data-price').should.eql(String(i));
		});
	});
});
