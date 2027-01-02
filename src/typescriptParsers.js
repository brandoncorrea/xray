import { parse } from "@babel/parser"

// Why Babel, when an acorn plugin would have kept one parser: on 5,717
// TypeScript files from published npm packages, @sveltejs/acorn-typescript
// 1.0.13 failed on 204, mostly on const type parameters. @babel/parser
// 8.1.3, set up as below, fails on 4, and tsc reports a syntax error in
// each of those too. Babel is pure JavaScript, and does not need the
// scanned project's typescript package.

// estree: build the node shapes acorn builds, so one reader serves both.
// decoratorAutoAccessors: accessor fields.
// deferredImportEvaluation: import defer, which TypeScript 5.9 accepts.
const PLUGINS_FOR_EVERY_FILE = [
  "estree",
  "decoratorAutoAccessors",
  "deferredImportEvaluation"
]

// With errorRecovery, Babel records some errors instead of throwing. Only
// these, which valid TypeScript trips, are let through. Any other recorded
// error is a syntax error, and the file warns and is skipped, as a
// JavaScript file with one does.
const TOLERATED_ERRORS = new Set([
  // a declare var merged with a class or interface of the same name
  "VarRedeclaration",
  // a namespace that exports a name imported in the module around it
  "ModuleExportUndefined",
  // a parameter decorator, when the standard decorators plugin parses
  "UnsupportedParameterDecorator",
  // a decorated declare or abstract member, when the standard decorators
  // plugin parses: experimental decorators accept such a field, and tsc
  // rejects such a method or accessor only in its checker
  "DecoratorAbstractMethod",
  // an optional rest parameter: tsc rejects it only in its checker, which
  // a @ts-ignore comment silences
  "PatternIsOptional",
  // module Name {} for a namespace: TypeScript 5 accepts it, and
  // TypeScript 6 rejects it only in its checker
  "InlineModuleDeclarationMustUseString"
])

export const typescriptParser = createTypescriptParser(["typescript"])
export const tsxParser = createTypescriptParser(["typescript", "jsx"])
export const declarationParser = createTypescriptParser([
  ["typescript", { dts: true }]
])

// Babel stands in for acorn, behind acorn's parse(source, options) call
function createTypescriptParser(languagePlugins) {
  // Gives the program, or the error that ended the attempt: one Babel
  // recorded after reading the whole file, or one it stopped at
  const attempt = (decorators, source, sourceType) => {
    try {
      const { program, errors } = parse(source, {
        sourceType,
        plugins: [...languagePlugins, ...PLUGINS_FOR_EVERY_FILE, decorators],
        errorRecovery: true,
        attachComment: false,
        locations: false
      })
      const error = errors.find(
        error => !TOLERATED_ERRORS.has(error.reasonCode)
      )
      return error ? { error, readWholeFile: true } : { program }
    } catch (error) {
      return { error, readWholeFile: false }
    }
  }
  // TypeScript has two decorator modes, and Babel a plugin for each.
  // decorators-legacy accepts parameter decorators but not export @d class.
  // decorators accepts export @d class, and records parameter decorators
  // as recoverable errors. Legacy goes first, so a file that parses with
  // it parses as it always has.
  return {
    parse: (source, { sourceType }) => {
      const legacy = attempt("decorators-legacy", source, sourceType)
      if (legacy.program) return legacy.program
      const standard = attempt("decorators", source, sourceType)
      if (standard.program) return standard.program
      throw syntaxError(legacy, standard)
    }
  }
}

// In Babel 8.1.3, standard decorators record an error, rather than stop,
// on some decorator forms legacy reads, such as @(factory)(). tsc rejects
// each such form still untolerated in both modes. Legacy records no error
// on a form standard reads. So an error legacy records after reading the
// whole file has nothing to do with the decorator mode, and comes first.
// Next comes one standard records after reading the whole file. Between
// two stops, the one that read further got past the decorators to the
// real error.
function syntaxError(legacy, standard) {
  if (legacy.readWholeFile) return legacy.error
  if (standard.readWholeFile) return standard.error
  return standard.error.pos > legacy.error.pos ? standard.error : legacy.error
}
