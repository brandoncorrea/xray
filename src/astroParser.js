import { loadAstroCompiler } from "./astroCompiler.js"
import { nodesIn } from "./syntaxNodes.js"

// Reads .astro files with Astro's own compiler, which gives the code
// between the --- lines, the expressions in the markup and the scripts as
// one syntax tree
export const astroParser = {
  parse(source) {
    const { ast, diagnostics } = loadAstroCompiler().parse(source)
    const error = diagnostics.find(({ severity }) => severity === "error")
    if (error) throw new SyntaxError(withPlace(error))
    return {
      body: [
        ...ast.frontmatter.program.body,
        // The markup is what a component exports
        { type: "ExportDefaultDeclaration", declaration: ast.body },
        ...bundledScripts(ast.body)
      ]
    }
  }
}

function withPlace({ text, labels: [{ line, column }] }) {
  return `${text} (${line}:${column})`
}

// Astro bundles <script src="./x.ts"> as if the script imported ./x.ts
function bundledScripts(markup) {
  return nodesIn(markup, isScriptTag)
    .flatMap(({ attributes }) => attributes)
    .filter(
      ({ name, value }) =>
        name?.name === "src" &&
        value?.type === "Literal" &&
        value.value.startsWith(".")
    )
    .map(({ value }) => ({
      type: "ImportDeclaration",
      source: value,
      start: value.start
    }))
}

function isScriptTag({ type, name }) {
  return type === "JSXOpeningElement" && name.name === "script"
}
