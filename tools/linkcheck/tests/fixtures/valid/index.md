# Valid links

[Sibling](target.md) and [nested](nested/page.markdown).
[Fragment](target.md#heading) and [query](target.md?view=plain#heading).
[Current heading](#valid-links) and [empty destination]().
[Directory](assets/) and [encoded space](assets/space%20name.txt).
[Angle brackets](<assets/space name.txt> "A title").
[Parentheses](assets/file(1).txt) and [escaped](assets/file\(1\).txt).
![Image](assets/icon.svg "Icon") and [![Linked image](assets/icon.svg)](target.md).
[Full reference][destination], [collapsed][], and [shortcut].
[Multiline](
  target.md
  "Title"
).
[Entity](assets/a&amp;b.txt).

[destination]: target.md "Title"
[collapsed]: target.md
[shortcut]: target.md

[Web](https://example.invalid/missing.md), [protocol relative](//example.invalid/x),
[email](mailto:someone@example.invalid), [custom](custom:missing),
and [site root](/missing.md).

`[Inline code](missing-inline.md)`

```markdown
[Fenced code](missing-fenced.md)
```

~~~markdown
![Another fence](missing-image.png)
~~~

    [Indented code](missing-indented.md)

<!-- [Comment](missing-comment.md) -->

\[Escaped link](missing-escaped.md)
[Undefined reference][not-defined]
