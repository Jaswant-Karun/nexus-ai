# Local Knowledge Graph

Organization-isolated entity-relationship graph (`memory/graph.py`) supporting `User`, `Project`, `Document`, `Concept`, `Agent`, `Task`, `Workflow`, `Decision`, `Technology` and typed relations (`BELONGS_TO`, `REFERENCES`, `DEPENDS_ON`, `CREATED_BY`, `EXECUTED_BY`, `RELATED_TO`, `DERIVED_FROM`, `VALIDATED_BY`) with bounded BFS traversal (`max_depth <= 4`) and cascading entity deletion.
