# Bundled diagram dependencies

The browser artifact includes unmodified third-party library code compiled by the plugin bundler. The plugin lockfile records exact versions.

| Library | Version | License and source |
| --- | --- | --- |
| elkjs | 0.12.1 | [Eclipse Public License 2.0](elkjs-LICENSE.md); source at [kieler/elkjs](https://github.com/kieler/elkjs) and [ELK](https://github.com/eclipse-elk/elk) |
| @panzoom/panzoom | 4.6.2 | [MIT](panzoom-LICENSE.txt); source at [timmywil/panzoom](https://github.com/timmywil/panzoom) |

ELK performs graph layout; Panzoom handles canvas transforms and gestures. Neither changes the canonical SysML model or communicates with a model provider.
